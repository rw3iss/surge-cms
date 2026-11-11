/**
 * WHERE an AI job runs — shared by every server feature that sends work to the
 * AI module (analytics digests, summaries, notification digests).
 *
 * Order: the preferred claude-broker pools (first one with an attached
 * session), else the broker's default pool, else the Anthropic API when it is
 * set up — else a clear "start a session" error instead of a job that would
 * sit in a queue nobody reads.
 */
import type { AiQueryBody, AiResult, AiStatusResponse, } from '@sitesurge/types';
import { ask, status, } from './index';
import { failedResult, } from './result';

export type AiTarget = { ok: true; opts: { provider: 'broker' | 'anthropic'; pool?: string; }; } | { ok: false; error: string; };

export const DEFAULT_NO_SESSION_MESSAGE = 'No AI session is available. Start a claude-broker pool in Plugins → Claude Broker → Setup → '
    + 'Start sessions — or add an Anthropic API key in Settings → AI.';

export function pickAiTarget(st: AiStatusResponse, preferredPools: Array<string | null | undefined>, noSession = DEFAULT_NO_SESSION_MESSAGE,): AiTarget {
    const pools = st.broker.reachable ? st.pools : [];
    const live = (name: string | null | undefined,) => Boolean(name,) && pools.some((p,) => p.name === name && p.attached > 0);
    for (const p of preferredPools) if (p && live(p,)) return { ok: true, opts: { provider: 'broker', pool: p, }, };
    if (live(st.broker.defaultPool,)) return { ok: true, opts: { provider: 'broker', pool: st.broker.defaultPool!, }, };
    const anthropic = st.providers.find((p,) => p.key === 'anthropic');
    if (anthropic?.available) return { ok: true, opts: { provider: 'anthropic', }, };
    return { ok: false, error: noSession, };
}

/** Resolve the target from the live AI status. Never throws. */
export async function aiTarget(preferredPools: Array<string | null | undefined>, noSession = DEFAULT_NO_SESSION_MESSAGE,): Promise<AiTarget> {
    try {
        return pickAiTarget(await status(), preferredPools, noSession,);
    } catch (e) {
        return { ok: false, error: `${noSession} (${(e as Error).message})`, };
    }
}

/**
 * Ask on the first available target — the generic "agent request" for server
 * work. Never throws; a missing session comes back as a failed result.
 */
export async function askOnTarget(
    prompt: string,
    opts: Omit<AiQueryBody, 'prompt' | 'provider' | 'pool'> & { pools: Array<string | null | undefined>; noSession?: string; },
): Promise<AiResult> {
    const { pools, noSession, ...rest } = opts;
    const target = await aiTarget(pools, noSession,);
    if (!target.ok) return failedResult('broker', target.error, { meta: { reason: 'no_session', }, },);
    return ask(prompt, { ...rest, ...target.opts, },);
}
