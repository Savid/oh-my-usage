import type { Account, AccountPriority, Limit, SavedReset } from '@/api';
import { formatShort } from './format';

/**
 * Usage older than this is called out: the provider has not answered for a
 * while. The gateway reads an idle account only every 15 to 20 minutes.
 */
export const STALE_USAGE_MS = 30 * 60_000;

// Every provider omp (v18.19.0) can hold a credential for, by its ID. The
// names are omp's own, shortened where omp adds what the login is for.
const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  abliteration: 'Abliteration',
  aiand: 'ai&',
  aimlapi: 'AIML API',
  'alibaba-coding-plan': 'Alibaba Coding Plan',
  'alibaba-token-plan': 'QwenCloud Token Plan',
  'amazon-bedrock': 'Amazon Bedrock',
  anthropic: 'Anthropic',
  apple: 'Apple Foundation Models',
  azure: 'Azure OpenAI',
  baseten: 'Baseten',
  'bedrock-mantle': 'Amazon Bedrock Mantle',
  cerebras: 'Cerebras',
  'charm-hyper': 'Charm Hyper',
  'cline-pass': 'ClinePass',
  'cloudflare-ai-gateway': 'Cloudflare AI Gateway',
  'cloudflare-workers-ai': 'Cloudflare Workers AI',
  commandcode: 'Command Code',
  coralbricks: 'CoralBricks',
  coreweave: 'CoreWeave',
  cursor: 'Cursor',
  deepinfra: 'DeepInfra',
  deepseek: 'DeepSeek',
  devin: 'Devin',
  'devin-cli': 'Devin CLI',
  'devin-windsurf': 'Devin Windsurf',
  exa: 'Exa',
  'factory-droid': 'Factory Droid',
  firepass: 'Fire Pass',
  fireworks: 'Fireworks',
  'github-copilot': 'GitHub Copilot',
  'gitlab-duo': 'GitLab Duo',
  'gitlab-duo-agent': 'GitLab Duo Agent',
  'gmi-cloud': 'GMI Cloud',
  google: 'Google Gemini',
  'google-antigravity': 'Google Antigravity',
  'google-gemini-cli': 'Gemini CLI',
  'google-vertex': 'Google Vertex AI',
  groq: 'Groq',
  helmcode: 'Helmcode',
  huggingface: 'Hugging Face',
  inception: 'Inception',
  kagi: 'Kagi',
  kilo: 'Kilo Gateway',
  'kimi-code': 'Kimi Code',
  liquid: 'Liquid AI',
  litellm: 'LiteLLM',
  'llama.cpp': 'llama.cpp',
  'lm-studio': 'LM Studio',
  local: 'Local models',
  meta: 'Meta',
  minimax: 'MiniMax',
  'minimax-code': 'MiniMax Token Plan',
  'minimax-code-cn': 'MiniMax Token Plan (China)',
  mistral: 'Mistral',
  modular: 'Modular',
  moonshot: 'Moonshot',
  'muse-code': 'Muse Code',
  nanogpt: 'NanoGPT',
  novita: 'Novita',
  nvidia: 'NVIDIA',
  ollama: 'Ollama',
  'ollama-cloud': 'Ollama Cloud',
  openai: 'OpenAI',
  'openai-codex': 'OpenAI Codex',
  'openai-codex-device': 'OpenAI Codex (device)',
  'opencode-go': 'OpenCode Go',
  'opencode-zen': 'OpenCode Zen',
  openrouter: 'OpenRouter',
  otari: 'Otari',
  parallel: 'Parallel',
  perplexity: 'Perplexity',
  qianfan: 'Qianfan',
  'qwen-portal': 'Qwen Portal',
  sakana: 'Sakana AI',
  sambanova: 'SambaNova',
  scaleway: 'Scaleway',
  siliconflow: 'SiliconFlow',
  'siliconflow-cn': 'SiliconFlow (China)',
  'singularityapi-dev': 'SingularityAPI',
  'singularityapi-tech': 'SingularityAPI Reserved Lanes',
  snowflake: 'Snowflake Cortex',
  stencil: 'Stencil',
  stepfun: 'StepFun',
  synthetic: 'Synthetic',
  tavily: 'Tavily',
  together: 'Together',
  typesafe: 'TypeSafe',
  umans: 'Umans',
  venice: 'Venice',
  'vercel-ai-gateway': 'Vercel AI Gateway',
  vllm: 'vLLM',
  'wafer-serverless': 'Wafer Serverless',
  web: 'Web search',
  xai: 'xAI',
  'xai-oauth': 'xAI Grok',
  xiaomi: 'Xiaomi MiMo',
  'xiaomi-token-plan-ams': 'Xiaomi Token Plan (Europe)',
  'xiaomi-token-plan-cn': 'Xiaomi Token Plan (China)',
  'xiaomi-token-plan-sgp': 'Xiaomi Token Plan (Singapore)',
  'yolo-auto': 'Yolo-Auto',
  zai: 'Z.ai',
  'zai-coding-plan': 'Z.ai Coding Plan',
  zenmux: 'ZenMux',
  'zhipu-coding-plan': 'Zhipu Coding Plan',
};

/** The provider IDs this build knows, in alphabetical order. */
export const KNOWN_PROVIDERS: readonly string[] = Object.keys(PROVIDER_NAMES);

/** A provider's display name; an ID this build does not know is shown as it is. */
export function providerName(provider: string): string {
  return PROVIDER_NAMES[provider] ?? provider;
}

/** What to call an account: its email, or its provider and what kind of credential it is. */
export function accountTitle(account: Account): string {
  if (account.email) return account.email;
  return `${providerName(account.provider)} ${account.kind === 'api_key' ? 'API key' : 'account'}`;
}

export interface ProviderGroup {
  provider: string;
  accounts: Account[];
}

/** Accounts grouped by provider, keeping the order the server sent. */
export function groupByProvider(accounts: readonly Account[]): ProviderGroup[] {
  const groups: ProviderGroup[] = [];
  for (const account of accounts) {
    const group = groups.find(candidate => candidate.provider === account.provider);
    if (group) group.accounts.push(account);
    else groups.push({ provider: account.provider, accounts: [account] });
  }
  return groups;
}

/**
 * A limit's name without what the row already says: the product's name in
 * front ("Claude 7 Day") and the word "limit" behind ("Weekly limit").
 */
export function shortLimitLabel(limit: Limit): string {
  const short = limit.label
    .replace(/^Claude\s+/i, '')
    .replace(/\s+limit$/i, '')
    .replace(/[()]/g, '');
  return short || limit.label;
}

const UNIT_TAGS: Readonly<Record<string, string>> = { hour: 'h', day: 'd', week: 'w', month: 'mo' };

/** How long a window lasts, in a few letters: from its length when given, else from its name. */
function lengthTag(limit: Limit): string | undefined {
  const seconds = limit.windowSeconds;
  if (seconds !== undefined) {
    if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
    return seconds < 86_400 ? `${Math.round(seconds / 3600)}h` : `${Math.round(seconds / 86_400)}d`;
  }
  const words = `${limit.windowLabel ?? ''} ${limit.label}`.toLowerCase();
  const counted = /(\d+)\s*(hour|day|week|month)/.exec(words);
  if (counted) return `${counted[1]}${UNIT_TAGS[counted[2]!]}`;
  if (/\bdaily\b/.test(words)) return '1d';
  if (/\bweekly\b/.test(words)) return '7d';
  if (/\bmonthly\b/.test(words)) return '1mo';
  return undefined;
}

/**
 * A window's name in a few letters, for a small mark: how long it lasts and
 * the model it is kept for, if any ("5h", "7d Fable"). Falls back to the
 * short label when neither can be read.
 */
export function limitTag(limit: Limit): string {
  const model = /\(([^)]+)\)/.exec(limit.label)?.[1]?.trim();
  return [lengthTag(limit), model].filter(Boolean).join(' ') || shortLimitLabel(limit);
}

/**
 * Resets this close together end the same window: a provider reports a
 * week's limits a second apart ("04:59:59" and "05:00:00").
 */
const SAME_RESET_MS = 3_600_000;

/**
 * Of some usage windows, the budget they live on: a week, not five hours. A
 * window known to be shorter than another is never it, however close its
 * reset falls. Of the rest, the one whose reset is furthest away, where
 * resets within an hour of it count as the same window and the first listed
 * of those wins: providers list the whole account's limit before a model's
 * own ("7 Day" before "7 Day (Fable)"). A window of unknown length, such as
 * a monthly limit, competes on its reset. Without any reset time, the first.
 */
export function budgetWindow<T>(
  windows: readonly T[],
  lengthOf: (window: T) => number | undefined,
  resetOf: (window: T) => number | undefined
): T | undefined {
  const longest = Math.max(0, ...windows.map(window => lengthOf(window) ?? 0));
  const candidates = windows.filter(window => (lengthOf(window) ?? longest) >= longest);
  const reset = (window: T): number => resetOf(window) ?? -Infinity;
  const furthest = Math.max(...candidates.map(reset));
  if (furthest === -Infinity) return candidates[0];

  return candidates.find(window => reset(window) >= furthest - SAME_RESET_MS);
}

/**
 * When omp's own longest block on a limit ends; undefined when none stands. A
 * block on a model (`tier:fable`) or a service tier leaves the account's other
 * limits serving.
 */
export function limitBlockedUntil(account: Account, limitId: string | undefined, now: number): number | undefined {
  const ends = account.blocks
    .filter(({ scope }) => {
      const tier = /tier:(.*)$/.exec(scope)?.[1];
      return tier === undefined || (limitId ?? '').endsWith(`:${tier}`);
    })
    .map(block => Date.parse(block.until));
  const last = Math.max(0, ...ends);
  return last > now ? last : undefined;
}

/**
 * The window an account's row is drawn for: of those that report usage, the
 * budget the account lives on (`budgetWindow`).
 */
export function primaryLimit(limits: readonly Limit[]): Limit | undefined {
  return budgetWindow(
    limits.filter(limit => limit.usedFraction !== undefined),
    limit => limit.windowSeconds,
    limit => (limit.resetsAt ? Date.parse(limit.resetsAt) : undefined)
  );
}

/** How close a limit is to stopping the account. */
export type LimitSeverity = 'normal' | 'warn' | 'danger';

/** At or above this used share, a limit is drawn as a warning. */
const WARN_USED = 0.8;

/** The severity of a used share: spent, nearly spent, or neither. */
export function severityOf(used: number): LimitSeverity {
  if (used >= 1) return 'danger';
  if (used >= WARN_USED) return 'warn';
  return 'normal';
}

/** A limit's severity, from the provider's own status first and its used share second. */
export function limitSeverity(limit: Limit): LimitSeverity {
  const fromShare = severityOf(limit.usedFraction ?? 0);
  if (limit.status === 'exhausted' || fromShare === 'danger') return 'danger';
  if (limit.status === 'warning' || fromShare === 'warn') return 'warn';
  return 'normal';
}

/** What spending a saved reset clears, in a few words: "full reset", "Fable week". */
export function resetKind(reset: SavedReset): string {
  return reset.scope === 'model' ? `${reset.model ?? 'model'} week` : 'full reset';
}

/** Whether a saved reset can be spent now or later; one the provider will not spend yet cannot. */
function spendable(reset: SavedReset): boolean {
  return reset.state !== 'unavailable';
}

/** With no window to judge it by, a saved reset is called lapsing in its last day. */
const LAST_DAY_MS = 24 * 3_600_000;

/**
 * The window a saved reset is for: the budget among those it clears
 * (`primaryLimit`), or the account's own when it does not say what it clears.
 */
export function resetWindow(reset: SavedReset, limits: readonly Limit[]): Limit | undefined {
  return primaryLimit(limits.filter(limit => reset.clears.includes(limit.id))) ?? primaryLimit(limits);
}

/**
 * Whether a saved reset has to be spent in the window it is in or be lost: it
 * can be spent, or may be, and it expires before its window
 * (`resetWindow`) resets on its own, so there is no later window to spend it
 * in. When that window gives no reset time, a reset is lapsing in its last
 * day.
 */
export function isLapsing(reset: SavedReset, limits: readonly Limit[], now: number): boolean {
  if (!spendable(reset) || reset.expiresAt === undefined) return false;
  const expires = Date.parse(reset.expiresAt);
  if (!(expires > now)) return false;

  const resetsAt = resetWindow(reset, limits)?.resetsAt;
  if (resetsAt === undefined) return expires - now <= LAST_DAY_MS;
  return Date.parse(resetsAt) >= expires;
}

/** When an account's saved resets lapse, and which of them must be spent first. */
export interface ResetOutlook {
  /** When the first that can be spent, or may be, expires; undefined when none does. */
  nextAt?: number;
  /** That first one. */
  next?: SavedReset;
  /** How many are lapsing (`isLapsing`). */
  lapsing: number;
  /** When the first of those expires. */
  lapsingAt?: number;
  /** That first lapsing one. */
  lapsingReset?: SavedReset;
}

/**
 * An account's saved resets read against its windows' clocks. With `handled`,
 * the one the gateway is on its way to spend by itself is not called lapsing:
 * nobody has to act on it.
 */
export function resetOutlook(account: Account, now: number, handled = false): ResetOutlook {
  const outlook: ResetOutlook = { lapsing: 0 };
  for (const reset of account.resets?.saved ?? []) {
    if (!spendable(reset) || reset.expiresAt === undefined) continue;
    const expires = Date.parse(reset.expiresAt);
    if (!(expires > now)) continue;

    if (outlook.nextAt === undefined || expires < outlook.nextAt) {
      outlook.nextAt = expires;
      outlook.next = reset;
    }
    if (handled && reset.planned && (reset.remainingCount ?? 1) === 1) continue;
    if (isLapsing(reset, account.limits, now)) {
      outlook.lapsing += 1;
      if (outlook.lapsingAt === undefined || expires < outlook.lapsingAt) {
        outlook.lapsingAt = expires;
        outlook.lapsingReset = reset;
      }
    }
  }
  return outlook;
}

/** The gateway's comparator steps, as a reader would say them. */
const STEPS: Record<string, string> = {
  blocked: 'blocked',
  'unblocks-later': 'its block ends later',
  plan: 'its plan',
  'service-tier': 'its service tier',
  'allowance-spent': 'its spent allowance',
  reserve: 'its reserve',
  'priority-boost': "a sibling's fresh window",
  hot: 'its nearly full 5h window',
  'account-priority': 'a configured priority',
  'usage-measured': 'its unmeasured usage',
  'secondary-drain': 'less of its week to use per hour',
  'secondary-used': 'more of its week used',
  'primary-drain': 'less of its 5h to use per hour',
  'primary-used': 'more of its 5h used',
  order: 'a tie, broken by stored order',
};

/** What put an account behind the one before it in the gateway's order; undefined for the first. */
export function priorityBehind(priority: AccountPriority): string | undefined {
  const step = priority.behindBecause;
  return step === undefined ? undefined : `Behind the account before it because of ${STEPS[step] ?? step}`;
}

/** Why the gateway's ranking puts an account where it stands, in a few words: "reset lapses in 1d", "under 10%". */
export function priorityReason(priority: AccountPriority, now: number): string {
  switch (priority.reason) {
    case 'paused':
      return 'paused';
    case 'blocked': {
      const until = priority.blockedUntil === undefined ? undefined : Date.parse(priority.blockedUntil);
      return until !== undefined && until > now ? `blocked ${formatShort(until - now)}` : 'blocked';
    }
    case 'allowance-spent':
      return 'allowance spent';
    case 'reserve':
      return priority.reservePct === undefined ? 'in reserve' : `under ${Math.round(priority.reservePct)}%`;
    case 'hot':
      return '5h nearly full';
    case 'lapsing': {
      const at = priority.lapsingAt === undefined ? undefined : Date.parse(priority.lapsingAt);
      return at !== undefined && at > now ? `reset lapses in ${formatShort(at - now)}` : 'reset lapsing';
    }
    case 'boost':
      return '5h untouched';
    case 'priority':
      return `priority ${priority.accountPriority}`;
    case 'unmeasured':
      return 'no usage';
    case 'headroom':
      return priority.weekUsed === undefined ? 'headroom' : `${Math.round((1 - priority.weekUsed) * 100)}% left`;
    case 'order':
      return priority.usageRanked ? 'tied' : 'stored order';
  }
}
