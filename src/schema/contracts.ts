import { POLICY_VERSION, SCHEMA_VERSION } from "./version.js";

export type TaskType =
  | "summarisation"
  | "coding"
  | "frontend_design"
  | "long_context"
  | "private_sensitive"
  | "general_chat";

export type RouteKind = "local" | "cloud" | "router" | "manual" | "none";

export type RouterPreset =
  | "balanced"
  | "local_first"
  | "best_quality"
  | "cheapest"
  | "private";

export type ProviderStatus =
  | "connected"
  | "rate_limited"
  | "quota_exhausted"
  | "not_configured";

export type QualityTier = "frontier" | "standard" | "cheap" | "unknown";
export type EvidenceSourceType =
  | "benchmark_payload"
  | "provider_account"
  | "user_preference"
  | "policy_rule";

export interface EvidenceCitation {
  id: string;
  source_type: EvidenceSourceType;
  source: string;
  source_path?: string;
  run_id?: string;
  model_id?: string;
  metric?: string;
  value?: string | number | boolean;
  unit?: string;
  summary: string;
}

export interface TaskQuality {
  score?: number;
  status: "measured" | "inferred" | "missing";
  source_category?: string;
  caveat?: string;
  evidence_id?: string;
}

export interface ModelCapability {
  schema_version: typeof SCHEMA_VERSION;
  id: string;
  display_name: string;
  kind: "local" | "cloud";
  runtime?: string;
  provider?: string;
  available: boolean;
  context_window_tokens?: number;
  quality: {
    mean?: number;
    coverage_90?: number;
    by_task_type: Partial<Record<TaskType, TaskQuality>>;
    benchmark_categories: Record<string, number>;
  };
  performance: {
    mean_decode_tps?: number;
    mean_prefill_tps?: number;
    mean_ttft_s?: number;
    mean_wall_s?: number;
    mean_output_tokens?: number;
    mean_prompt_tokens?: number;
  };
  hardware?: {
    gpu_names?: string[];
    vram_peak_mb?: number;
    energy_j?: number;
  };
  cost: {
    price_source: "not_configured" | "user_config" | "benchmark_energy_only";
    local_energy_j_per_task?: number;
    cloud_price_profile_id?: string;
  };
  risks: {
    context_spill?: "none" | "unknown" | "detected";
    frontend_visual_judgement?: "measured" | "needs_judge" | "not_measured";
    saturated_benchmark?: boolean;
    caveats: string[];
  };
  evidence: EvidenceCitation[];
}

export interface ProviderModel {
  id: string;
  display_name?: string;
  quality_tier: QualityTier;
  context_window_tokens?: number;
  available: boolean;
  notes?: string;
}

export interface ProviderAccount {
  schema_version: typeof SCHEMA_VERSION;
  provider: string;
  status: ProviderStatus;
  default_model?: string;
  models: ProviderModel[];
  evidence: EvidenceCitation[];
}

export interface Route {
  kind: RouteKind;
  model?: string;
  provider?: string;
  runtime?: string;
  preset?: RouterPreset;
  availability?: "available" | "not_configured" | "rate_limited" | "quota_exhausted" | "unavailable";
  condition?: string;
}

export interface UserPreferences {
  schema_version: typeof SCHEMA_VERSION;
  preset: RouterPreset;
  local_only?: boolean;
  cloud_only?: boolean;
  privacy_mode?: "standard" | "strict";
  manual_route?: Route;
  acceptance_thresholds?: Partial<Record<TaskType, number>>;
}

export interface PolicyProfile {
  schema_version: typeof SCHEMA_VERSION;
  policy_version: typeof POLICY_VERSION;
  profile_id: string;
  created_at: string;
  source: {
    kind: "metis_leaderboard_payload" | "manual" | "mixed";
    path?: string;
    payload_version?: string;
    metis_version?: string;
    run_id?: string;
    suite_dir?: string;
    suite_version?: string;
  };
  machine?: {
    fingerprint_id?: string;
    cpu?: string;
    ram_total_gb?: number;
    gpus?: Array<Record<string, unknown>>;
    os?: string;
  };
  models: ModelCapability[];
  provider_accounts: ProviderAccount[];
  user_preferences: UserPreferences;
  notes: string[];
}

export interface PromptSignal {
  kind: string;
  match: string;
}

export interface PromptClassification {
  task_type: TaskType;
  confidence: number;
  estimated_tokens: number;
  signals: PromptSignal[];
}

export interface RouteScore {
  route: Route;
  total: number;
  components: {
    quality: number;
    speed: number;
    cost: number;
    privacy: number;
    availability: number;
    risk_penalty: number;
    preference_bonus: number;
  };
  evidence: EvidenceCitation[];
  warnings: string[];
}

export interface RouteDecision {
  schema_version: typeof SCHEMA_VERSION;
  policy_version: typeof POLICY_VERSION;
  created_at: string;
  task_type: TaskType;
  prompt_profile: {
    estimated_tokens: number;
    signals: PromptSignal[];
    raw_prompt_stored: false;
    prompt_sha256: string;
  };
  router_preset: RouterPreset;
  selected_route: Route;
  confidence: number;
  fallback_routes: Route[];
  reason: string;
  evidence: EvidenceCitation[];
  scores: RouteScore[];
  warnings: string[];
  reproducibility: {
    ruleset_version: string;
    deterministic: true;
    profile_id: string;
  };
}

export function defaultUserPreferences(): UserPreferences {
  return {
    schema_version: SCHEMA_VERSION,
    preset: "balanced",
    privacy_mode: "standard",
    local_only: false,
    cloud_only: false,
    acceptance_thresholds: {
      summarisation: 0.72,
      coding: 0.78,
      frontend_design: 0.82,
      long_context: 0.8,
      private_sensitive: 0.7,
      general_chat: 0.7
    }
  };
}
