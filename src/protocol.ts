import readline from 'node:readline';
import process from 'node:process';
import { ApifyClient } from './apifyClient.ts';
import {
    ACTOR_IDS,
    TOOL_DEFINITIONS,
    executeTool,
} from './tools.ts';

export const SERVER_NAME = 'zclxsss-compliance-mcp';
export const SERVER_VERSION = '1.0.0';
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const;

export const JSON_RPC_ERRORS = {
    PARSE_ERROR: -32700,
    INVALID_REQUEST: -32600,
    METHOD_NOT_FOUND: -32601,
    INVALID_PARAMS: -32602,
    INTERNAL_ERROR: -32603,
} as const;

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
    jsonrpc: '2.0';
    id?: JsonRpcId;
    method: string;
    params?: Record<string, unknown>;
}

export interface JsonRpcSuccessResponse {
    jsonrpc: '2.0';
    id: JsonRpcId;
    result: unknown;
}

export interface JsonRpcErrorObject {
    code: number;
    message: string;
    data?: unknown;
}

export interface JsonRpcErrorResponse {
    jsonrpc: '2.0';
    id: JsonRpcId;
    error: JsonRpcErrorObject;
}

export type JsonRpcResponse = JsonRpcSuccessResponse | JsonRpcErrorResponse;

export interface McpServerOptions {
    apifyClient?: ApifyClient;
    maxResultChars?: number;
    debug?: boolean;
}

const RESOURCES = [
    {
        uri: 'compliance://actors/catalog',
        name: 'zclxsss Apify Store Actors Catalog',
        description:
            'Metadata, Apify Store URLs, and MCP tool mapping for all 5 live compliance, GEO/MCP security, EPREL, and MedTech Actors by zclxsss.',
        mimeType: 'application/json',
    },
    {
        uri: 'compliance://setup/apify-token',
        name: 'Apify API Token Setup Guide',
        description:
            'Step-by-step guide to obtain a free APIFY_TOKEN and configure zclxsss-compliance-mcp in Claude Desktop, Cursor, Windsurf, VS Code, and Antigravity.',
        mimeType: 'text/markdown',
    },
] as const;

const PROMPTS = [
    {
        name: 'eu-supplier-onboarding-kyb',
        description:
            'Run offline preflight validation followed by live EU VIES VAT, EORI, GLEIF LEI, and optional OFAC SDN verification for a supplier.',
        arguments: [
            {
                name: 'companyName',
                description: 'Legal entity name of the supplier (e.g. "SAP SE").',
                required: true,
            },
            {
                name: 'vatNumber',
                description: 'EU/UK VAT number with 2-letter prefix (e.g. "DE143454214").',
                required: true,
            },
            {
                name: 'lei',
                description: 'Optional 20-character ISO 17442 LEI (e.g. "529900D6BF99LW9R2E68").',
                required: false,
            },
        ],
    },
    {
        name: 'domain-ai-readiness-audit',
        description:
            'Audit a company domain for AI crawler access (robots.txt), /llms.txt spec validity, Schema.org GEO richness, A2A agent.json, and EU AI Act tdmrep.json.',
        arguments: [
            {
                name: 'domain',
                description: 'Target website domain (e.g. "stripe.com").',
                required: true,
            },
        ],
    },
    {
        name: 'medtech-safety-watch',
        description:
            'Check recent UK MHRA and Health Canada medical device and pharmaceutical safety alerts and recalls.',
        arguments: [
            {
                name: 'keywords',
                description: 'Optional comma-separated keywords (e.g. "insulin, pacemaker, infusion pump").',
                required: false,
            },
            {
                name: 'sinceDate',
                description: 'Optional ISO 8601 date cutoff (e.g. "2026-01-01").',
                required: false,
            },
        ],
    },
] as const;

function buildCatalogResourceJson(): string {
    return JSON.stringify(
        {
            publisher: 'zclxsss',
            storeProfileUrl: 'https://apify.com/zclxsss',
            pricingModel: 'Pay-Per-Event (PPE) on Apify Store',
            actors: [
                {
                    toolName: 'verify_eu_trade_kyb',
                    actorId: ACTOR_IDS.verify_eu_trade_kyb,
                    url: 'https://apify.com/zclxsss/eu-trade-kyb-verifier',
                    category: 'EU/UK Trade & Customs KYB (VIES VAT, EORI, GLEIF LEI, OFAC SDN)',
                },
                {
                    toolName: 'monitor_api_mcp_changes',
                    actorId: ACTOR_IDS.monitor_api_mcp_changes,
                    url: 'https://apify.com/zclxsss/api-mcp-breaking-change-monitor',
                    category: 'OpenAPI, GraphQL & Remote MCP Breaking-Change / Rug-Pull Monitoring',
                },
                {
                    toolName: 'audit_ai_geo_mcp_readiness',
                    actorId: ACTOR_IDS.audit_ai_geo_mcp_readiness,
                    url: 'https://apify.com/zclxsss/ai-geo-mcp-readiness-auditor',
                    category: 'GEO, AI Crawler, /llms.txt, A2A & Remote MCP Security Auditing',
                },
                {
                    toolName: 'enrich_eu_eprel_products',
                    actorId: ACTOR_IDS.enrich_eu_eprel_products,
                    url: 'https://apify.com/zclxsss/eu-eprel-merchant-compliance-enricher',
                    category: 'EU EPREL Energy Labels, EU 2023/1669 Repairability & Google Merchant EC:EPREL',
                },
                {
                    toolName: 'monitor_medtech_pharma_recalls',
                    actorId: ACTOR_IDS.monitor_medtech_pharma_recalls,
                    url: 'https://apify.com/zclxsss/medtech-pharma-regulatory-monitor',
                    category: 'UK MHRA, Health Canada & EU EUDAMED MedTech/Pharma Safety Monitoring',
                },
            ],
            offlineTools: [
                {
                    toolName: 'preflight_eu_ids_offline',
                    tokenRequired: false,
                    category: 'Local EU VAT syntax, EORI format & LEI ISO 17442 MOD-97 checksum validator',
                },
            ],
        },
        null,
        2,
    );
}

function buildSetupGuideMarkdown(): string {
    return [
        '# Setting Up `APIFY_TOKEN` for `zclxsss-compliance-mcp`',
        '',
        '1. Create or sign in to a free Apify account at https://console.apify.com.',
        '2. Open **Settings → API & Integrations**: https://console.apify.com/settings/integrations.',
        '3. Copy your Personal API token and pass it as the `APIFY_TOKEN` environment variable in your MCP client config:',
        '',
        '```json',
        '{',
        '  "mcpServers": {',
        '    "zclxsss-compliance": {',
        '      "command": "npx",',
        '      "args": ["-y", "zclxsss-compliance-mcp"],',
        '      "env": {',
        '        "APIFY_TOKEN": "YOUR_APIFY_TOKEN"',
        '      }',
        '    }',
        '  }',
        '}',
        '```',
        '',
        '> Tip: You can call `preflight_eu_ids_offline` immediately without an `APIFY_TOKEN` to verify the MCP connection and run local EU VAT / EORI / LEI MOD-97 checks.',
    ].join('\n');
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeSuccess(id: JsonRpcId, result: unknown): JsonRpcSuccessResponse {
    return {
        jsonrpc: '2.0',
        id,
        result,
    };
}

function makeError(
    id: JsonRpcId,
    code: number,
    message: string,
    data?: unknown,
): JsonRpcErrorResponse {
    return {
        jsonrpc: '2.0',
        id,
        error: {
            code,
            message,
            ...(data !== undefined ? { data } : {}),
        },
    };
}

export class McpServer {
    private readonly apifyClient: ApifyClient;
    private readonly maxResultChars?: number;
    private readonly debug: boolean;

    constructor(options: McpServerOptions = {}) {
        this.apifyClient = options.apifyClient ?? new ApifyClient();
        this.maxResultChars = options.maxResultChars;
        this.debug = options.debug ?? process.env.MCP_DEBUG === '1';
    }

    async handleRawMessage(rawLine: string): Promise<JsonRpcResponse | null> {
        let parsed: unknown;
        try {
            parsed = JSON.parse(rawLine);
        } catch {
            return makeError(null, JSON_RPC_ERRORS.PARSE_ERROR, 'Parse error: invalid JSON.');
        }

        return this.handleRequest(parsed);
    }

    async handleRequest(message: unknown): Promise<JsonRpcResponse | null> {
        if (!isObject(message)) {
            return makeError(null, JSON_RPC_ERRORS.INVALID_REQUEST, 'Invalid Request: message must be a JSON object.');
        }

        const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
        const id: JsonRpcId =
            typeof message.id === 'string' || typeof message.id === 'number' || message.id === null
                ? message.id
                : null;

        if (message.jsonrpc !== '2.0' || typeof message.method !== 'string' || message.method.trim().length === 0) {
            return makeError(
                hasId ? id : null,
                JSON_RPC_ERRORS.INVALID_REQUEST,
                'Invalid Request: expected jsonrpc="2.0" and a non-empty string method.',
            );
        }

        const method = message.method;
        const params = isObject(message.params) ? message.params : undefined;

        // Notifications have no id and MUST NOT receive a response
        if (!hasId) {
            if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
                return null;
            }
            return null;
        }

        try {
            switch (method) {
                case 'initialize': {
                    const requestedVersion =
                        params && typeof params.protocolVersion === 'string'
                            ? params.protocolVersion
                            : undefined;
                    const negotiatedVersion =
                        requestedVersion &&
                        (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requestedVersion)
                            ? requestedVersion
                            : SUPPORTED_PROTOCOL_VERSIONS[0];

                    return makeSuccess(id, {
                        protocolVersion: negotiatedVersion,
                        capabilities: {
                            tools: { listChanged: false },
                            resources: { subscribe: false, listChanged: false },
                            prompts: { listChanged: false },
                        },
                        serverInfo: {
                            name: SERVER_NAME,
                            version: SERVER_VERSION,
                        },
                        instructions:
                            'Provides 5 Apify-backed compliance, GEO/MCP security, EU EPREL, and MedTech regulatory tools (requiring APIFY_TOKEN) plus 1 zero-token local tool (preflight_eu_ids_offline) for instant EU VAT/EORI/LEI MOD-97 checks.',
                    });
                }

                case 'ping': {
                    return makeSuccess(id, {});
                }

                case 'tools/list': {
                    return makeSuccess(id, {
                        tools: TOOL_DEFINITIONS,
                    });
                }

                case 'tools/call': {
                    if (!params || typeof params.name !== 'string' || params.name.trim().length === 0) {
                        return makeError(
                            id,
                            JSON_RPC_ERRORS.INVALID_PARAMS,
                            'Invalid params: tools/call requires a non-empty string "name".',
                        );
                    }
                    const toolResult = await executeTool(
                        params.name,
                        params.arguments,
                        this.apifyClient,
                        { maxResultChars: this.maxResultChars },
                    );
                    return makeSuccess(id, toolResult);
                }

                case 'resources/list': {
                    return makeSuccess(id, {
                        resources: RESOURCES,
                    });
                }

                case 'resources/read': {
                    if (!params || typeof params.uri !== 'string') {
                        return makeError(
                            id,
                            JSON_RPC_ERRORS.INVALID_PARAMS,
                            'Invalid params: resources/read requires a string "uri".',
                        );
                    }
                    if (params.uri === 'compliance://actors/catalog') {
                        return makeSuccess(id, {
                            contents: [
                                {
                                    uri: params.uri,
                                    mimeType: 'application/json',
                                    text: buildCatalogResourceJson(),
                                },
                            ],
                        });
                    }
                    if (params.uri === 'compliance://setup/apify-token') {
                        return makeSuccess(id, {
                            contents: [
                                {
                                    uri: params.uri,
                                    mimeType: 'text/markdown',
                                    text: buildSetupGuideMarkdown(),
                                },
                            ],
                        });
                    }
                    return makeError(
                        id,
                        JSON_RPC_ERRORS.INVALID_PARAMS,
                        `Unknown resource URI: "${params.uri}".`,
                    );
                }

                case 'prompts/list': {
                    return makeSuccess(id, {
                        prompts: PROMPTS,
                    });
                }

                case 'prompts/get': {
                    if (!params || typeof params.name !== 'string') {
                        return makeError(
                            id,
                            JSON_RPC_ERRORS.INVALID_PARAMS,
                            'Invalid params: prompts/get requires a string "name".',
                        );
                    }
                    const promptArgs = isObject(params.arguments) ? params.arguments : {};
                    return this.resolvePrompt(id, params.name, promptArgs);
                }

                default: {
                    return makeError(
                        id,
                        JSON_RPC_ERRORS.METHOD_NOT_FOUND,
                        `Method not found: "${method}".`,
                    );
                }
            }
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            return makeError(id, JSON_RPC_ERRORS.INTERNAL_ERROR, `Internal server error: ${msg}`);
        }
    }

    private resolvePrompt(
        id: JsonRpcId,
        name: string,
        args: Record<string, unknown>,
    ): JsonRpcResponse {
        if (name === 'eu-supplier-onboarding-kyb') {
            const companyName = typeof args.companyName === 'string' && args.companyName.trim()
                ? args.companyName.trim()
                : 'SAP SE';
            const vatNumber = typeof args.vatNumber === 'string' && args.vatNumber.trim()
                ? args.vatNumber.trim()
                : 'DE143454214';
            const lei = typeof args.lei === 'string' && args.lei.trim()
                ? args.lei.trim()
                : undefined;

            const text = [
                `Perform an EU trade KYB onboarding check for "${companyName}" (VAT: ${vatNumber}${lei ? `, LEI: ${lei}` : ''}):`,
                '1. First call `preflight_eu_ids_offline` to verify VAT syntax and LEI ISO 17442 MOD-97 checksum locally.',
                '2. Then call `verify_eu_trade_kyb` to check live EU VIES VAT validity, GLEIF LEI status, and compute the KYB risk summary.',
                '3. Summarize legal name match, VAT validity, LEI status, and any compliance flags.',
            ].join('\n');

            return makeSuccess(id, {
                description: 'EU supplier onboarding KYB verification workflow',
                messages: [
                    {
                        role: 'user',
                        content: { type: 'text', text },
                    },
                ],
            });
        }

        if (name === 'domain-ai-readiness-audit') {
            const domain = typeof args.domain === 'string' && args.domain.trim()
                ? args.domain.trim()
                : 'stripe.com';

            const text = [
                `Run \`audit_ai_geo_mcp_readiness\` for "${domain}" with checkLlmsFull=true.`,
                'Report the 0–100 AI/GEO readiness score, robots.txt AI crawler allowances, /llms.txt validity, Schema.org JSON-LD gaps, and prioritized remediation steps.',
            ].join('\n');

            return makeSuccess(id, {
                description: 'AI-Agent readiness and GEO audit workflow',
                messages: [
                    {
                        role: 'user',
                        content: { type: 'text', text },
                    },
                ],
            });
        }

        if (name === 'medtech-safety-watch') {
            const keywords = typeof args.keywords === 'string' && args.keywords.trim()
                ? args.keywords.split(',').map((s) => s.trim()).filter(Boolean)
                : [];
            const sinceDate = typeof args.sinceDate === 'string' && args.sinceDate.trim()
                ? args.sinceDate.trim()
                : undefined;

            const text = [
                `Run \`monitor_medtech_pharma_recalls\` with enableUkMhra=true, enableHealthCanadaRecalls=true, enableEuEudamed=false${keywords.length ? `, keywords=${JSON.stringify(keywords)}` : ''}${sinceDate ? `, sinceDate="${sinceDate}"` : ''}.`,
                'Group findings by severity (CRITICAL, HIGH, MEDIUM, INFO) and highlight actionable medical device or drug recall notices.',
            ].join('\n');

            return makeSuccess(id, {
                description: 'MedTech & Pharma regulatory safety alert check',
                messages: [
                    {
                        role: 'user',
                        content: { type: 'text', text },
                    },
                ],
            });
        }

        return makeError(id, JSON_RPC_ERRORS.INVALID_PARAMS, `Unknown prompt: "${name}".`);
    }

    startStdio(
        input: NodeJS.ReadableStream = process.stdin,
        output: NodeJS.WritableStream = process.stdout,
        errorStream: NodeJS.WritableStream = process.stderr,
    ): readline.Interface {
        const rl = readline.createInterface({
            input,
            crlfDelay: Infinity,
        });

        let queue: Promise<void> = Promise.resolve();

        if (this.debug) {
            errorStream.write(`[${SERVER_NAME}] v${SERVER_VERSION} listening on stdio\n`);
        }

        rl.on('line', (line: string) => {
            const trimmed = line.trim();
            if (!trimmed) return;

            queue = queue
                .then(async () => {
                    const response = await this.handleRawMessage(trimmed);
                    if (response !== null) {
                        output.write(`${JSON.stringify(response)}\n`);
                    }
                })
                .catch((err: unknown) => {
                    const msg = err instanceof Error ? err.message : String(err);
                    errorStream.write(`[${SERVER_NAME}] unhandled error: ${msg}\n`);
                });
        });

        return rl;
    }
}
