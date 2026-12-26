export const DEFAULT_APIFY_BASE_URL = 'https://api.apify.com/v2';
export const DEFAULT_TIMEOUT_SECS = 120;
export const MIN_TIMEOUT_SECS = 5;
export const MAX_TIMEOUT_SECS = 300;
export const DEFAULT_MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB

export type ApifyErrorCode =
    | 'MISSING_TOKEN'
    | 'INVALID_ACTOR_ID'
    | 'UNAUTHORIZED'
    | 'PAYMENT_REQUIRED'
    | 'FORBIDDEN'
    | 'NOT_FOUND'
    | 'RATE_LIMITED'
    | 'TIMEOUT'
    | 'RESPONSE_TOO_LARGE'
    | 'INVALID_RESPONSE'
    | 'UPSTREAM_ERROR'
    | 'NETWORK_ERROR';

export interface ApifyClientOptions {
    token?: string;
    baseUrl?: string;
    timeoutSecs?: number;
    maxResponseBytes?: number;
    fetchImpl?: typeof fetch;
    /** Optional millisecond abort override for deterministic unit tests; bounded to 300s. */
    abortTimeoutMs?: number;
}

export interface RunActorOptions {
    timeoutSecs?: number;
    maxItems?: number;
    abortTimeoutMs?: number;
}

export interface ApifyRunResult {
    actorId: string;
    items: unknown[];
    itemCount: number;
    durationMs: number;
    status: number;
}

export class ApifyClientError extends Error {
    readonly code: ApifyErrorCode;
    readonly statusCode?: number;
    readonly hint?: string;

    constructor(
        message: string,
        code: ApifyErrorCode,
        statusCode?: number,
        hint?: string,
    ) {
        super(message);
        this.name = 'ApifyClientError';
        this.code = code;
        this.statusCode = statusCode;
        this.hint = hint;
    }
}

const ACTOR_ID_PATTERN = /^[a-zA-Z0-9._-]+~[a-zA-Z0-9._-]+$/;

export function clampTimeoutSecs(value?: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return DEFAULT_TIMEOUT_SECS;
    }
    const rounded = Math.round(value);
    if (rounded < MIN_TIMEOUT_SECS) return MIN_TIMEOUT_SECS;
    if (rounded > MAX_TIMEOUT_SECS) return MAX_TIMEOUT_SECS;
    return rounded;
}

export function redactSecrets(text: string, secret?: string): string {
    let sanitized = text;
    if (secret && secret.trim().length > 0) {
        const trimmed = secret.trim();
        sanitized = sanitized.split(trimmed).join('[REDACTED]');
        const encoded = encodeURIComponent(trimmed);
        if (encoded !== trimmed) {
            sanitized = sanitized.split(encoded).join('[REDACTED]');
        }
    }
    sanitized = sanitized.replace(/apify_api_[A-Za-z0-9_-]+/g, '[REDACTED]');
    sanitized = sanitized.replace(/(Bearer\s+)[^\s"',;]+/gi, '$1[REDACTED]');
    sanitized = sanitized.replace(/([?&]token=)[^&\s"']+/gi, '$1[REDACTED]');
    return sanitized;
}

function createAbortError(signal: AbortSignal): Error {
    if (signal.reason instanceof Error) {
        if (signal.reason.name === 'AbortError') {
            return signal.reason;
        }
        const abortErr = new Error(signal.reason.message);
        abortErr.name = 'AbortError';
        return abortErr;
    }
    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    return abortErr;
}

async function readBoundedText(
    response: Response,
    maxBytes: number,
    signal?: AbortSignal,
): Promise<string> {
    if (signal?.aborted) {
        if (response.body) {
            try {
                await response.body.cancel();
            } catch {
                // Ignore stream cancel errors
            }
        }
        throw createAbortError(signal);
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
        const declaredLength = Number.parseInt(contentLengthHeader, 10);
        if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
            if (response.body) {
                try {
                    await response.body.cancel();
                } catch {
                    // Ignore stream cancel errors
                }
            }
            throw new ApifyClientError(
                `Apify response exceeded maximum allowed size of ${maxBytes} bytes (declared ${declaredLength} bytes).`,
                'RESPONSE_TOO_LARGE',
                response.status,
                'Reduce batch size or maxRecordsPerSource/maxProducts and retry.',
            );
        }
    }

    if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let totalBytes = 0;

        let onAbort: (() => void) | undefined;
        let abortPromise: Promise<never> | undefined;

        if (signal) {
            abortPromise = new Promise<never>((_resolve, reject) => {
                onAbort = () => {
                    const abortErr = createAbortError(signal);
                    void reader.cancel(abortErr).catch(() => {
                        // Ignore cancel errors
                    });
                    reject(abortErr);
                };
                if (signal.aborted) {
                    onAbort();
                } else {
                    signal.addEventListener('abort', onAbort, { once: true });
                }
            });
            abortPromise.catch(() => {
                // Prevent unhandled rejection when stream finishes before abort
            });
        }

        try {
            while (true) {
                if (signal?.aborted) {
                    throw createAbortError(signal);
                }
                const { done, value } = abortPromise
                    ? await Promise.race([reader.read(), abortPromise])
                    : await reader.read();
                if (signal?.aborted) {
                    throw createAbortError(signal);
                }
                if (done) break;
                if (value) {
                    totalBytes += value.byteLength;
                    if (totalBytes > maxBytes) {
                        try {
                            await reader.cancel();
                        } catch {
                            // Ignore cancel errors
                        }
                        throw new ApifyClientError(
                            `Apify response exceeded maximum allowed size of ${maxBytes} bytes.`,
                            'RESPONSE_TOO_LARGE',
                            response.status,
                            'Reduce batch size or maxRecordsPerSource/maxProducts and retry.',
                        );
                    }
                    chunks.push(value);
                }
            }
        } finally {
            if (signal && onAbort) {
                signal.removeEventListener('abort', onAbort);
            }
            try {
                reader.releaseLock();
            } catch {
                // Ignore lock release errors
            }
        }

        const combined = new Uint8Array(totalBytes);
        let offset = 0;
        for (const chunk of chunks) {
            combined.set(chunk, offset);
            offset += chunk.byteLength;
        }
        return new TextDecoder('utf-8', { fatal: false }).decode(combined);
    }

    let buffer: ArrayBuffer;
    if (signal) {
        if (signal.aborted) {
            throw createAbortError(signal);
        }
        let onAbort: (() => void) | undefined;
        const abortPromise = new Promise<never>((_resolve, reject) => {
            onAbort = () => reject(createAbortError(signal));
            signal.addEventListener('abort', onAbort, { once: true });
        });
        abortPromise.catch(() => {
            // Prevent unhandled rejection when buffer finishes before abort
        });
        try {
            buffer = await Promise.race([response.arrayBuffer(), abortPromise]);
        } finally {
            if (onAbort) {
                signal.removeEventListener('abort', onAbort);
            }
        }
    } else {
        buffer = await response.arrayBuffer();
    }

    if (buffer.byteLength > maxBytes) {
        throw new ApifyClientError(
            `Apify response exceeded maximum allowed size of ${maxBytes} bytes.`,
            'RESPONSE_TOO_LARGE',
            response.status,
            'Reduce batch size or maxRecordsPerSource/maxProducts and retry.',
        );
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(buffer);
}

function extractUpstreamErrorSummary(rawBody: string, secret?: string): string {
    const trimmed = rawBody.trim();
    if (!trimmed) return '';
    try {
        const parsed = JSON.parse(trimmed) as { error?: { message?: unknown; type?: unknown } };
        if (parsed && typeof parsed === 'object' && parsed.error && typeof parsed.error === 'object') {
            const msg = typeof parsed.error.message === 'string' ? parsed.error.message : '';
            const type = typeof parsed.error.type === 'string' ? parsed.error.type : '';
            const combined = [type, msg].filter(Boolean).join(': ');
            if (combined) {
                return redactSecrets(combined, secret).slice(0, 300);
            }
        }
    } catch {
        // Not JSON; fall through to raw snippet
    }
    return redactSecrets(trimmed, secret).slice(0, 300);
}

export class ApifyClient {
    private readonly tokenOverride?: string;
    private readonly baseUrl: string;
    private readonly defaultTimeoutSecs: number;
    private readonly maxResponseBytes: number;
    private readonly fetchImpl: typeof fetch;
    private readonly abortTimeoutMs?: number;

    constructor(options: ApifyClientOptions = {}) {
        this.tokenOverride = options.token;
        this.baseUrl = (options.baseUrl ?? DEFAULT_APIFY_BASE_URL).replace(/\/+$/, '');
        this.defaultTimeoutSecs = clampTimeoutSecs(options.timeoutSecs);
        this.maxResponseBytes =
            typeof options.maxResponseBytes === 'number' && options.maxResponseBytes > 0
                ? Math.floor(options.maxResponseBytes)
                : DEFAULT_MAX_RESPONSE_BYTES;
        this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
        this.abortTimeoutMs = options.abortTimeoutMs;
    }

    private resolveToken(): string {
        const raw = this.tokenOverride !== undefined ? this.tokenOverride : process.env.APIFY_TOKEN;
        return typeof raw === 'string' ? raw.trim() : '';
    }

    async runActorSyncGetDatasetItems(
        actorId: string,
        input: Record<string, unknown>,
        options: RunActorOptions = {},
    ): Promise<ApifyRunResult> {
        if (!ACTOR_ID_PATTERN.test(actorId)) {
            throw new ApifyClientError(
                `Invalid Apify Actor ID format: "${actorId}". Expected "username~actor-name".`,
                'INVALID_ACTOR_ID',
            );
        }

        const token = this.resolveToken();
        if (!token) {
            throw new ApifyClientError(
                'APIFY_TOKEN is not configured. Get a free Apify API token at https://console.apify.com/settings/integrations and set the APIFY_TOKEN environment variable in your MCP client config.',
                'MISSING_TOKEN',
                401,
                'You can test this MCP server immediately with zero API token by calling the local "preflight_eu_ids_offline" tool.',
            );
        }

        const timeoutSecs = clampTimeoutSecs(options.timeoutSecs ?? this.defaultTimeoutSecs);
        const query = new URLSearchParams({ timeout: String(timeoutSecs) });
        if (typeof options.maxItems === 'number' && Number.isFinite(options.maxItems) && options.maxItems > 0) {
            query.set('limit', String(Math.floor(options.maxItems)));
        }

        const url = `${this.baseUrl}/acts/${encodeURIComponent(actorId)}/run-sync-get-dataset-items?${query.toString()}`;
        const abortMsRaw = options.abortTimeoutMs ?? this.abortTimeoutMs ?? timeoutSecs * 1000;
        const abortMs = Math.max(10, Math.min(MAX_TIMEOUT_SECS * 1000, Math.floor(abortMsRaw)));

        const controller = new AbortController();
        const timer = setTimeout(() => {
            controller.abort(new Error(`Request timed out after ${abortMs}ms`));
        }, abortMs);

        const startedAt = Date.now();
        let response: Response;
        let bodyText: string;

        try {
            try {
                response = await this.fetchImpl(url, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                        'User-Agent': 'zclxsss-compliance-mcp/1.0.0',
                    },
                    body: JSON.stringify(input),
                    signal: controller.signal,
                });
            } catch (err: unknown) {
                const rawMsg = err instanceof Error ? err.message : String(err);
                const safeMsg = redactSecrets(rawMsg, token);
                const isAbort =
                    controller.signal.aborted ||
                    (err instanceof Error && err.name === 'AbortError');

                if (isAbort) {
                    throw new ApifyClientError(
                        `Apify Actor "${actorId}" request timed out after ${timeoutSecs}s.`,
                        'TIMEOUT',
                        408,
                        'Increase timeoutSecs (up to 300) or reduce batch size and retry.',
                    );
                }

                throw new ApifyClientError(
                    `Network error calling Apify Actor "${actorId}": ${safeMsg}`,
                    'NETWORK_ERROR',
                    undefined,
                    'Check outbound HTTPS access to https://api.apify.com and retry.',
                );
            }

            try {
                bodyText = await readBoundedText(response, this.maxResponseBytes, controller.signal);
            } catch (err: unknown) {
                if (err instanceof ApifyClientError) {
                    throw err;
                }
                const isAbort =
                    controller.signal.aborted ||
                    (err instanceof Error && err.name === 'AbortError');

                if (isAbort) {
                    throw new ApifyClientError(
                        `Apify Actor "${actorId}" request timed out after ${timeoutSecs}s.`,
                        'TIMEOUT',
                        408,
                        'Increase timeoutSecs (up to 300) or reduce batch size and retry.',
                    );
                }

                const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err), token);
                throw new ApifyClientError(
                    `Failed reading response from Apify Actor "${actorId}": ${safeMsg}`,
                    'NETWORK_ERROR',
                    response.status,
                );
            }
        } finally {
            clearTimeout(timer);
        }

        const durationMs = Date.now() - startedAt;

        if (!response.ok) {
            const upstream = extractUpstreamErrorSummary(bodyText, token);
            const detail = upstream ? ` (${upstream})` : '';

            if (response.status === 401) {
                throw new ApifyClientError(
                    `Apify authentication failed (HTTP 401): your APIFY_TOKEN is invalid or revoked.${detail}`,
                    'UNAUTHORIZED',
                    401,
                    'Generate or copy a valid Apify API token at https://console.apify.com/settings/integrations.',
                );
            }
            if (response.status === 402) {
                throw new ApifyClientError(
                    `Apify usage or credit limit reached (HTTP 402).${detail}`,
                    'PAYMENT_REQUIRED',
                    402,
                    'Check your Apify plan or monthly usage limit at https://console.apify.com/billing.',
                );
            }
            if (response.status === 403) {
                throw new ApifyClientError(
                    `Apify access denied (HTTP 403) for Actor "${actorId}".${detail}`,
                    'FORBIDDEN',
                    403,
                    'Ensure your APIFY_TOKEN has permission to run public Store Actors.',
                );
            }
            if (response.status === 404) {
                throw new ApifyClientError(
                    `Apify Actor "${actorId}" was not found (HTTP 404).${detail}`,
                    'NOT_FOUND',
                    404,
                    'Browse live Actors at https://apify.com/zclxsss.',
                );
            }
            if (response.status === 408 || response.status === 504) {
                throw new ApifyClientError(
                    `Apify Actor "${actorId}" timed out before returning dataset items (HTTP ${response.status}).${detail}`,
                    'TIMEOUT',
                    response.status,
                    'Increase timeoutSecs (up to 300) or run a smaller batch.',
                );
            }
            if (response.status === 429) {
                throw new ApifyClientError(
                    `Apify API rate limit exceeded (HTTP 429).${detail}`,
                    'RATE_LIMITED',
                    429,
                    'Wait a few seconds and retry with lower concurrency.',
                );
            }

            throw new ApifyClientError(
                `Apify API error (HTTP ${response.status}) running "${actorId}".${detail}`,
                'UPSTREAM_ERROR',
                response.status,
                'Retry shortly or inspect Actor status at https://apify.com/zclxsss.',
            );
        }

        let parsed: unknown;
        try {
            parsed = bodyText.trim().length > 0 ? JSON.parse(bodyText) : [];
        } catch (err: unknown) {
            const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err), token);
            throw new ApifyClientError(
                `Apify Actor "${actorId}" returned invalid JSON: ${safeMsg}`,
                'INVALID_RESPONSE',
                response.status,
            );
        }

        const items = Array.isArray(parsed) ? parsed : [parsed];
        return {
            actorId,
            items,
            itemCount: items.length,
            durationMs,
            status: response.status,
        };
    }
}
