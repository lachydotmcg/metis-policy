import type { PromptClassification, PromptSignal, TaskType } from "../schema/contracts.js";

interface PatternGroup {
  taskType: TaskType;
  kind: string;
  patterns: RegExp[];
}

const GROUPS: PatternGroup[] = [
  {
    taskType: "private_sensitive",
    kind: "sensitive",
    patterns: [
      /\b(api[_ -]?key|secret|password|token|private key|credential)\b/i,
      /\b(confidential|private|sensitive|personal data|pii)\b/i,
      /\b(medical record|diagnosis|patient|legal advice|bank statement)\b/i
    ]
  },
  {
    taskType: "long_context",
    kind: "long_context",
    patterns: [
      /\b(long document|entire document|full transcript|whole repo|large codebase)\b/i,
      /\b(100 pages|hundreds of pages|book-length|long-context|context window)\b/i,
      /\b(across all files|scan the repository|compare these documents)\b/i
    ]
  },
  {
    taskType: "frontend_design",
    kind: "frontend_design",
    patterns: [
      /\b(frontend|front-end|landing page|dashboard|ui|ux|figma|wireframe)\b/i,
      /\b(react component|tailwind|css|responsive layout|visual design)\b/i,
      /\b(make.*look|redesign|polish the interface|hero section)\b/i
    ]
  },
  {
    taskType: "coding",
    kind: "coding",
    patterns: [
      /\b(write|fix|debug|refactor|implement|unit test|stack trace)\b.*\b(code|function|class|api|bug)\b/i,
      /\btypescript|javascript|python|rust|go|sql|html|css|tsx|jsx\b/i,
      /```/
    ]
  },
  {
    taskType: "summarisation",
    kind: "summarisation",
    patterns: [
      /\b(summarise|summarize|summary|tl;dr|bullet points|key points)\b/i,
      /\b(condense|recap|briefing|digest)\b/i
    ]
  }
];

export function classifyPrompt(prompt: string): PromptClassification {
  const estimatedTokens = estimateTokens(prompt);
  const signals: PromptSignal[] = [];

  for (const group of GROUPS) {
    const match = firstMatch(prompt, group.patterns);
    if (match) {
      signals.push({ kind: group.kind, match });
      return {
        task_type: group.taskType,
        confidence: confidenceFor(group.taskType, estimatedTokens, signals.length),
        estimated_tokens: estimatedTokens,
        signals
      };
    }
  }

  if (estimatedTokens > 6000) {
    signals.push({ kind: "length", match: `estimated ${estimatedTokens} tokens` });
    return {
      task_type: "long_context",
      confidence: 0.84,
      estimated_tokens: estimatedTokens,
      signals
    };
  }

  return {
    task_type: "general_chat",
    confidence: 0.55,
    estimated_tokens: estimatedTokens,
    signals: [{ kind: "default", match: "no specialised task signal" }]
  };
}

export function estimateTokens(text: string): number {
  if (!text.trim()) {
    return 0;
  }
  return Math.max(1, Math.ceil(text.length / 4));
}

function firstMatch(prompt: string, patterns: RegExp[]): string | undefined {
  for (const pattern of patterns) {
    const match = prompt.match(pattern);
    if (match?.[0]) {
      return match[0];
    }
  }
  return undefined;
}

function confidenceFor(taskType: TaskType, estimatedTokens: number, signalCount: number): number {
  const base: Record<TaskType, number> = {
    private_sensitive: 0.9,
    long_context: 0.82,
    frontend_design: 0.78,
    coding: 0.74,
    summarisation: 0.76,
    general_chat: 0.55
  };
  const lengthBonus = taskType === "long_context" && estimatedTokens > 6000 ? 0.08 : 0;
  const signalBonus = Math.min(0.08, signalCount * 0.02);
  return Math.min(0.98, base[taskType] + lengthBonus + signalBonus);
}
