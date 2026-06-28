import type { Route, RouteDecision, RouteScore } from "../schema/contracts.js";

export function renderDecision(decision: RouteDecision): string {
  const lines = [
    `Route: ${routeLabel(decision.selected_route)}`,
    `Confidence: ${decision.confidence.toFixed(2)}`,
    `Task: ${decision.task_type}`,
    `Preset: ${decision.router_preset.replace("_", "-")}`,
    `Fallback: ${fallbackLabel(decision.fallback_routes)}`,
    `Reason: ${decision.reason}`,
    "Evidence:"
  ];
  for (const evidence of decision.evidence.slice(0, 8)) {
    lines.push(`- ${evidence.summary}`);
  }
  if (decision.warnings.length > 0) {
    lines.push("Warnings:");
    for (const warning of decision.warnings) {
      lines.push(`- ${warning}`);
    }
  }
  lines.push("Scores:");
  for (const score of decision.scores.slice(0, 5)) {
    lines.push(`- ${routeLabel(score.route)}: ${score.total.toFixed(3)} ${componentSummary(score)}`);
  }
  return lines.join("\n");
}

export function routeLabel(route: Route): string {
  if (route.kind === "none") {
    return "none";
  }
  const parts: string[] = [route.kind];
  if (route.provider) parts.push(route.provider);
  if (route.runtime) parts.push(route.runtime);
  if (route.model) parts.push(route.model);
  if (route.availability && route.availability !== "available") {
    parts.push(`(${route.availability})`);
  }
  return parts.join(" / ");
}

function fallbackLabel(routes: Route[]): string {
  if (routes.length === 0) {
    return "none";
  }
  return routes.map(routeLabel).join("; ");
}

function componentSummary(score: RouteScore): string {
  const c = score.components;
  return `(quality ${c.quality.toFixed(2)}, speed ${c.speed.toFixed(2)}, cost ${c.cost.toFixed(2)}, privacy ${c.privacy.toFixed(2)}, risk -${c.risk_penalty.toFixed(2)})`;
}
