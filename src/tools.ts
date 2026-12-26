import { ApifyClient, ApifyClientError, redactSecrets } from './apifyClient.ts';
import {
    validateEuIdentifiersOffline,
    type OfflineEntityInput,
} from './offlineValidator.ts';

export interface McpToolAnnotations {
    title?: string;
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
}

export interface McpToolDefinition {
    name: string;
    title: string;
    description: string;
    inputSchema: Record<string, unknown>;
    annotations: McpToolAnnotations;
}

export interface McpToolCallResult {
    content: Array<{ type: 'text'; text: string }>;
    isError?: boolean;
}

export const MAX_RESULT_TEXT_CHARS = 120_000;

export const ACTOR_IDS = {
    verify_eu_trade_kyb: 'zclxsss~eu-trade-kyb-verifier',
    monitor_api_mcp_changes: 'zclxsss~api-mcp-breaking-change-monitor',
    audit_ai_geo_mcp_readiness: 'zclxsss~ai-geo-mcp-readiness-auditor',
    enrich_eu_eprel_products: 'zclxsss~eu-eprel-merchant-compliance-enricher',
    monitor_medtech_pharma_recalls: 'zclxsss~medtech-pharma-regulatory-monitor',
} as const;

const EPREL_LANGUAGES = [
    'EN', 'DE', 'FR', 'ES', 'IT', 'NL', 'PL', 'PT', 'SV', 'DA',
    'FI', 'CS', 'EL', 'HU', 'RO', 'BG', 'HR', 'SK', 'SL', 'ET',
    'LV', 'LT', 'MT', 'GA',
] as const;

export const TOOL_DEFINITIONS: McpToolDefinition[] = [
    {
        name: 'verify_eu_trade_kyb',
        title: 'EU/UK Trade & Customs KYB Verifier',
        description:
            'Batch-verify counterparties across official EU VIES VAT (with optional legal consultationNumber proof), EU EORI customs registry, GLEIF LEI corporate identities, and optional US Treasury OFAC SDN sanctions screening via Apify Actor zclxsss/eu-trade-kyb-verifier.',
        annotations: {
            title: 'Verify EU/UK Trade KYB (VIES, EORI, LEI, OFAC)',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
        inputSchema: {
            type: 'object',
            properties: {
                entities: {
                    type: 'array',
                    minItems: 1,
                    description:
                        'Counterparties to verify. Example: [{ "referenceId": "SUP-001", "companyName": "SAP SE", "countryCode": "DE", "vatNumber": "DE143454214", "lei": "529900D6BF99LW9R2E68" }].',
                    items: {
                        type: 'object',
                        properties: {
                            referenceId: { type: 'string', description: 'Optional caller reference ID (e.g. SUP-001).' },
                            companyName: { type: 'string', description: 'Declared legal entity name (e.g. "SAP SE").' },
                            countryCode: { type: 'string', description: '2-letter ISO country code (e.g. "DE").' },
                            vatNumber: { type: 'string', description: 'EU/UK VAT number with 2-letter prefix (e.g. "DE143454214").' },
                            eoriNumber: { type: 'string', description: 'EU/UK EORI customs number.' },
                            lei: { type: 'string', description: '20-character ISO 17442 LEI (e.g. "529900D6BF99LW9R2E68").' },
                            traderStreet: { type: 'string', description: 'Optional street address for VIES trader match.' },
                            traderPostalCode: { type: 'string', description: 'Optional postal code for VIES trader match.' },
                            traderCity: { type: 'string', description: 'Optional city for VIES trader match.' },
                        },
                    },
                },
                requesterVatNumber: {
                    type: 'string',
                    description:
                        'Optional: Your own valid EU VAT number (e.g. "DE143454214") so VIES returns a legally binding consultationNumber proof.',
                },
                enableSanctionsCheck: {
                    type: 'boolean',
                    default: false,
                    description: 'Screen resolved legal names against official US Treasury OFAC SDN CSV (or custom sanctionsListUrl).',
                },
                sanctionsListUrl: {
                    type: 'string',
                    description: 'Optional override URL for a public CSV or JSON sanctions dataset.',
                },
                sanctionsThreshold: {
                    type: 'number',
                    minimum: 0.5,
                    maximum: 1,
                    default: 0.78,
                    description: 'Normalized similarity score threshold (0.50–1.00) to flag potential sanctions matches.',
                },
                maxConcurrency: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 10,
                    default: 3,
                    description: 'Maximum counterparties verified in parallel (keep 1–5 to respect EU VIES limits).',
                },
                requestTimeoutMs: {
                    type: 'integer',
                    minimum: 5000,
                    maximum: 60000,
                    default: 20000,
                    description: 'Upstream HTTP timeout in milliseconds per official registry request.',
                },
                timeoutSecs: {
                    type: 'integer',
                    minimum: 5,
                    maximum: 300,
                    default: 120,
                    description: 'Overall Apify synchronous run timeout in seconds (5–300).',
                },
            },
            required: ['entities'],
        },
    },
    {
        name: 'monitor_api_mcp_changes',
        title: 'API & MCP Breaking-Change Monitor',
        description:
            'Diff OpenAPI 3.0/3.1, Swagger 2.0, GraphQL introspection, and Remote MCP Server (tools/list) schemas against stateful Apify Key-Value Store baselines to detect breaking changes, deprecations, and MCP tool-description rug-pulls via Apify Actor zclxsss/api-mcp-breaking-change-monitor.',
        annotations: {
            title: 'Monitor OpenAPI, GraphQL & Remote MCP Changes',
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
        inputSchema: {
            type: 'object',
            properties: {
                targets: {
                    type: 'array',
                    minItems: 1,
                    description:
                        'API specs or remote MCP servers to monitor. Example: [{ "id": "petstore-openapi", "name": "Swagger Petstore OpenAPI 3.0", "type": "openapi", "url": "https://petstore3.swagger.io/api/v3/openapi.json" }].',
                    items: {
                        type: 'object',
                        properties: {
                            id: { type: 'string', description: 'Optional stable identifier for snapshot storage.' },
                            name: { type: 'string', description: 'Human-readable target name.' },
                            type: {
                                type: 'string',
                                enum: ['openapi', 'mcp', 'graphql'],
                                description: 'Protocol/spec type to introspect.',
                            },
                            url: { type: 'string', description: 'Target OpenAPI JSON/YAML URL, GraphQL endpoint, or remote MCP endpoint.' },
                            headers: {
                                type: 'object',
                                additionalProperties: { type: 'string' },
                                description: 'Optional HTTP headers for authenticated schema endpoints.',
                            },
                            timeoutMs: { type: 'integer', minimum: 1000, maximum: 120000 },
                        },
                        required: ['name', 'type', 'url'],
                    },
                },
                snapshotStoreName: {
                    type: 'string',
                    default: 'api-mcp-monitor-snapshots',
                    description: 'Named Apify Key-Value Store used to persist schema baselines.',
                },
                updateBaseline: {
                    type: 'boolean',
                    default: true,
                    description: 'Save the latest schema snapshot as the new baseline after diffing.',
                },
                notifyOn: {
                    type: 'string',
                    enum: ['BREAKING_ONLY', 'ANY_CHANGE', 'ALWAYS'],
                    default: 'BREAKING_ONLY',
                    description: 'Controls when webhook alerts are dispatched.',
                },
                webhookUrl: {
                    type: 'string',
                    description: 'Optional Slack, Discord, n8n, or generic HTTP webhook URL.',
                },
                webhookFormat: {
                    type: 'string',
                    enum: ['auto', 'slack', 'discord', 'generic'],
                    default: 'auto',
                    description: 'Payload format for the primary webhook.',
                },
                webhookHeaders: {
                    type: 'object',
                    additionalProperties: { type: 'string' },
                    description: 'Optional extra HTTP headers sent with the primary webhook.',
                },
                webhooks: {
                    type: 'array',
                    description: 'Optional list of additional webhook targets.',
                    items: { type: 'object' },
                },
                requestTimeoutMs: {
                    type: 'integer',
                    minimum: 1000,
                    maximum: 120000,
                    default: 20000,
                    description: 'Default timeout in milliseconds for schema fetches and webhook calls.',
                },
                maxConcurrency: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 20,
                    default: 5,
                    description: 'Maximum number of targets checked concurrently.',
                },
                timeoutSecs: {
                    type: 'integer',
                    minimum: 5,
                    maximum: 300,
                    default: 120,
                    description: 'Overall Apify synchronous run timeout in seconds (5–300).',
                },
            },
            required: ['targets'],
        },
    },
    {
        name: 'audit_ai_geo_mcp_readiness',
        title: 'AI-Agent Readiness, GEO & MCP/A2A Security Auditor',
        description:
            'Audit website domains for AI crawler access (12 bots in robots.txt), /llms.txt & /llms-full.txt spec validity, Schema.org GEO JSON-LD richness, Google A2A (/.well-known/agent.json), EU AI Act Art. 53 (/.well-known/tdmrep.json), RFC 9728 MCP OAuth discovery, and remote MCP server tool-poisoning risks via Apify Actor zclxsss/ai-geo-mcp-readiness-auditor.',
        annotations: {
            title: 'Audit Website AI/GEO Readiness & Remote MCP Security',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
        inputSchema: {
            type: 'object',
            properties: {
                domains: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Domains or URLs to audit (e.g. ["stripe.com", "anthropic.com"]).',
                },
                mcpServers: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Optional remote MCP Streamable HTTP / SSE server URLs to audit for OAuth & tool-poisoning risks.',
                },
                checkLlmsFull: {
                    type: 'boolean',
                    default: true,
                    description: 'Also fetch and validate /llms-full.txt in addition to /llms.txt.',
                },
                maxConcurrency: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 20,
                    default: 5,
                    description: 'Maximum domains or MCP servers audited concurrently.',
                },
                requestTimeoutSecs: {
                    type: 'integer',
                    minimum: 3,
                    maximum: 60,
                    default: 12,
                    description: 'Per-endpoint HTTP timeout in seconds.',
                },
                userAgent: {
                    type: 'string',
                    description: 'Optional custom HTTP User-Agent header.',
                },
                timeoutSecs: {
                    type: 'integer',
                    minimum: 5,
                    maximum: 300,
                    default: 120,
                    description: 'Overall Apify synchronous run timeout in seconds (5–300).',
                },
            },
        },
    },
    {
        name: 'enrich_eu_eprel_products',
        title: 'EU EPREL & Google Merchant (EC:EPREL) Compliance Enricher',
        description:
            'Validate EU EPREL energy labels, EU 2023/1669 smartphone/tablet repairability classes, and generate ready-to-reimport Google Merchant Center EC:EPREL supplemental feed fields from direct products, Google Merchant feeds, or Shopify stores via Apify Actor zclxsss/eu-eprel-merchant-compliance-enricher.',
        annotations: {
            title: 'Validate EU EPREL Labels & Enrich Merchant Feeds',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: true,
        },
        inputSchema: {
            type: 'object',
            properties: {
                products: {
                    type: 'array',
                    description:
                        'Direct products to validate. Example: [{ "sku": "TYRE-MICHELIN-1375639", "eprelId": "1375639", "declaredEnergyClass": "A" }, { "sku": "TYRE-LANDSAIL-1849302", "certification": "EC:EPREL:1849302" }].',
                    items: {
                        type: 'object',
                        properties: {
                            sku: { type: 'string' },
                            gtin: { type: 'string' },
                            eprelId: { type: 'string', description: 'Numeric European Commission EPREL registration ID (e.g. "1375639").' },
                            declaredEnergyClass: { type: 'string', description: 'Declared energy efficiency class (e.g. "A").' },
                            certification: { type: 'string', description: 'Google Merchant certification string (e.g. "EC:EPREL:1849302").' },
                            title: { type: 'string' },
                            price: { type: 'string' },
                        },
                    },
                },
                googleMerchantFeedUrl: {
                    type: 'string',
                    description: 'Optional public URL to a Google Merchant Center feed (CSV, TSV, RSS 2.0 XML, or Atom XML).',
                },
                shopifyStoreUrl: {
                    type: 'string',
                    description: 'Optional public Shopify storefront URL (fetches /products.json?limit=250).',
                },
                eprelApiKey: {
                    type: 'string',
                    description: 'Optional European Commission EPREL API key (standard single-product lookups work unauthenticated).',
                },
                ficheLanguage: {
                    type: 'string',
                    enum: [...EPREL_LANGUAGES],
                    default: 'EN',
                    description: '2-letter EU language code for official EPREL product information sheet (fichePdfUrl) links.',
                },
                requireRepairabilityForMobile: {
                    type: 'boolean',
                    default: true,
                    description: 'Flag MISSING_REPAIRABILITY_CLASS for EU 2023/1669 smartphones & tablets without official repairability class.',
                },
                maxProducts: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 50000,
                    default: 1000,
                    description: 'Maximum total products validated across all sources.',
                },
                maxConcurrency: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 15,
                    default: 4,
                    description: 'Maximum parallel EPREL API lookups.',
                },
                requestTimeoutMs: {
                    type: 'integer',
                    minimum: 3000,
                    maximum: 60000,
                    default: 15000,
                    description: 'Upstream HTTP timeout in milliseconds.',
                },
                timeoutSecs: {
                    type: 'integer',
                    minimum: 5,
                    maximum: 300,
                    default: 120,
                    description: 'Overall Apify synchronous run timeout in seconds (5–300).',
                },
            },
        },
    },
    {
        name: 'monitor_medtech_pharma_recalls',
        title: 'Global MedTech & Pharma Regulatory Monitor',
        description:
            'Monitor medical device & drug safety alerts, recalls, drug product updates, and MDR/IVDR registrations across UK MHRA, Health Canada (Recalls + DPD), and EU EUDAMED with Key-Value Store deduplication and webhook alerting via Apify Actor zclxsss/medtech-pharma-regulatory-monitor.',
        annotations: {
            title: 'Monitor UK MHRA, Health Canada & EU EUDAMED Safety Alerts',
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
        },
        inputSchema: {
            type: 'object',
            properties: {
                enableUkMhra: {
                    type: 'boolean',
                    default: true,
                    description: 'Query GOV.UK Search API for UK MHRA Medical Safety Alerts and Drug Safety Updates.',
                },
                mhraDocumentTypes: {
                    type: 'array',
                    items: { type: 'string' },
                    default: ['medical_safety_alert', 'drug_safety_update'],
                    description: 'GOV.UK content_store_document_type values for UK MHRA.',
                },
                enableHealthCanadaRecalls: {
                    type: 'boolean',
                    default: true,
                    description: 'Fetch Health Canada Recalls & Safety Alerts Open Data JSON (Health Products, Medical Devices, Drugs).',
                },
                enableHealthCanadaDpd: {
                    type: 'boolean',
                    default: false,
                    description: 'Query Health Canada Drug Product Database (DPD) REST API.',
                },
                healthCanadaDin: {
                    type: 'string',
                    description: 'Optional 8-digit Drug Identification Number (DIN) filter (e.g. "02242919").',
                },
                healthCanadaBrandQuery: {
                    type: 'string',
                    description: 'Optional drug brand name query for Health Canada DPD (e.g. "OZEMPIC").',
                },
                healthCanadaDpdStatus: {
                    type: 'string',
                    enum: ['', '2', '1', '3', '4'],
                    default: '',
                    description: 'Optional DPD status code (2=Marketed, 1=Approved, 3=Cancelled Pre Market, 4=Cancelled Post Market).',
                },
                enableEuEudamed: {
                    type: 'boolean',
                    default: false,
                    description:
                        'Query EU EUDAMED Public Search API for MDR/IVDR UDI-DI registrations. Defaults to false because ec.europa.eu enforces datacenter IP rate limits; auto-enabled when any EUDAMED filter is supplied.',
                },
                eudamedTradeName: { type: 'string', description: 'Optional EU EUDAMED device trade name filter.' },
                eudamedBasicUdi: { type: 'string', description: 'Optional EU EUDAMED Basic UDI-DI filter.' },
                eudamedRiskClassCode: {
                    type: 'string',
                    enum: ['', 'CLASS_I', 'CLASS_IIA', 'CLASS_IIB', 'CLASS_III', 'CLASS_A', 'CLASS_B', 'CLASS_C', 'CLASS_D'],
                    default: '',
                    description: 'Optional MDR/IVDR risk class filter.',
                },
                eudamedLegislation: {
                    type: 'string',
                    enum: ['', 'MDR', 'IVDR'],
                    default: '',
                    description: 'Optional EU regulation filter (MDR or IVDR).',
                },
                enableEuEudamedActors: {
                    type: 'boolean',
                    default: false,
                    description: 'Query EU EUDAMED Economic Operators (/actors).',
                },
                eudamedSrn: { type: 'string', description: 'Optional Single Registration Number (SRN, e.g. "DE-MF-000005123").' },
                eudamedActorName: { type: 'string', description: 'Optional manufacturer or economic operator name filter.' },
                keywords: {
                    type: 'array',
                    items: { type: 'string' },
                    default: [],
                    description: 'Optional case-insensitive keywords (e.g. ["insulin", "pacemaker", "infusion pump"]).',
                },
                sinceDate: {
                    type: 'string',
                    description: 'Optional ISO 8601 date cutoff (e.g. "2025-01-01").',
                },
                maxRecordsPerSource: {
                    type: 'integer',
                    minimum: 1,
                    maximum: 200,
                    default: 20,
                    description: 'Maximum filtered records emitted per enabled source.',
                },
                onlyNewSinceLastRun: {
                    type: 'boolean',
                    default: true,
                    description: 'Persist seen record keys in a named Apify Key-Value Store so scheduled runs only emit new notices.',
                },
                stateStoreName: {
                    type: 'string',
                    default: 'medtech-regulatory-state',
                    description: 'Named Apify Key-Value Store for deduplication cursoring.',
                },
                stateKey: {
                    type: 'string',
                    default: 'seen-records-v1',
                    description: 'Cursor key inside the named Key-Value Store.',
                },
                webhookUrl: { type: 'string', description: 'Optional Slack/Discord/n8n alert webhook URL.' },
                webhookFormat: {
                    type: 'string',
                    enum: ['auto', 'slack', 'discord', 'generic'],
                    default: 'auto',
                },
                webhookMinSeverity: {
                    type: 'string',
                    enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'INFO'],
                    default: 'HIGH',
                },
                webhookHeaders: {
                    type: 'object',
                    additionalProperties: { type: 'string' },
                },
                requestTimeoutMs: {
                    type: 'integer',
                    minimum: 3000,
                    maximum: 60000,
                    default: 20000,
                },
                timeoutSecs: {
                    type: 'integer',
                    minimum: 5,
                    maximum: 300,
                    default: 120,
                    description: 'Overall Apify synchronous run timeout in seconds (5–300).',
                },
            },
        },
    },
    {
        name: 'preflight_eu_ids_offline',
        title: 'Offline EU VAT / EORI / LEI Preflight Validator (Zero Token)',
        description:
            'Instantly validate EU/UK VAT country syntax, EU/UK EORI format, and GLEIF LEI ISO 17442 MOD-97 check digits completely offline with zero network calls and zero APIFY_TOKEN required. Ideal for testing this MCP server or pre-validating inputs before calling verify_eu_trade_kyb.',
        annotations: {
            title: 'Validate EU VAT, EORI & LEI Offline (Zero Token)',
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
        inputSchema: {
            type: 'object',
            properties: {
                referenceId: { type: 'string', description: 'Optional reference ID for a single entity.' },
                countryCode: { type: 'string', description: 'Optional 2-letter ISO fallback country code for VAT numbers without prefix.' },
                vatNumber: { type: 'string', description: 'EU/UK VAT number to syntax-check (e.g. "DE143454214").' },
                eoriNumber: { type: 'string', description: 'EU/UK EORI customs number to format-check (e.g. "DE143454214").' },
                lei: { type: 'string', description: '20-character LEI to check format and ISO 17442 MOD-97 checksum (e.g. "529900D6BF99LW9R2E68").' },
                entities: {
                    type: 'array',
                    description: 'Optional batch of entities to preflight-validate together.',
                    items: {
                        type: 'object',
                        properties: {
                            referenceId: { type: 'string' },
                            countryCode: { type: 'string' },
                            vatNumber: { type: 'string' },
                            eoriNumber: { type: 'string' },
                            lei: { type: 'string' },
                        },
                    },
                },
            },
        },
    },
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function splitTimeoutAndPayload(
    args: Record<string, unknown>,
): { timeoutSecs?: number; payload: Record<string, unknown> } {
    const payload: Record<string, unknown> = {};
    let timeoutSecs: number | undefined;

    for (const [key, value] of Object.entries(args)) {
        if (value === undefined) continue;
        if (key === 'timeoutSecs') {
            if (typeof value === 'number' && Number.isFinite(value)) {
                timeoutSecs = value;
            }
            continue;
        }
        payload[key] = value;
    }

    return { timeoutSecs, payload };
}

function formatDatasetOutput(
    actorId: string,
    items: unknown[],
    durationMs: number,
    maxChars = MAX_RESULT_TEXT_CHARS,
): string {
    const fullEnvelope = {
        actor: actorId.replace('~', '/'),
        storeUrl: `https://apify.com/${actorId.replace('~', '/')}`,
        durationMs,
        totalItems: items.length,
        returnedItems: items.length,
        truncated: false,
        items,
    };

    const serialized = JSON.stringify(fullEnvelope, null, 2);
    if (serialized.length <= maxChars) {
        return serialized;
    }

    const kept: unknown[] = [];
    let currentSize = 300;
    for (const item of items) {
        const itemJson = JSON.stringify(item, null, 2);
        if (currentSize + itemJson.length + 10 > maxChars) {
            break;
        }
        kept.push(item);
        currentSize += itemJson.length + 4;
    }

    const truncatedEnvelope = {
        actor: actorId.replace('~', '/'),
        storeUrl: `https://apify.com/${actorId.replace('~', '/')}`,
        durationMs,
        totalItems: items.length,
        returnedItems: kept.length,
        truncated: true,
        truncationNote: `Returned ${kept.length} of ${items.length} dataset items to fit within the ${maxChars}-character MCP response limit.`,
        items: kept,
    };

    const result = JSON.stringify(truncatedEnvelope, null, 2);
    if (result.length <= maxChars) {
        return result;
    }

    return JSON.stringify(
        {
            actor: actorId.replace('~', '/'),
            durationMs,
            totalItems: items.length,
            returnedItems: 0,
            truncated: true,
            truncationNote: 'First item exceeded MCP text size cap; reduce batch size or fetch dataset via Apify Console.',
        },
        null,
        2,
    );
}

function errorResult(message: string, details?: Record<string, unknown>): McpToolCallResult {
    const body = details ? JSON.stringify({ error: message, ...details }, null, 2) : message;
    return {
        isError: true,
        content: [{ type: 'text', text: body }],
    };
}

export async function executeTool(
    name: string,
    rawArgs: unknown,
    client: ApifyClient,
    options?: { maxResultChars?: number },
): Promise<McpToolCallResult> {
    const args = rawArgs === undefined || rawArgs === null ? {} : rawArgs;
    if (!isPlainObject(args)) {
        return errorResult('Tool arguments must be a JSON object.');
    }

    if (name === 'preflight_eu_ids_offline') {
        try {
            const summary = validateEuIdentifiersOffline(
                args as OfflineEntityInput & { entities?: OfflineEntityInput[] },
            );
            return {
                content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }],
            };
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            return errorResult(msg);
        }
    }

    if (!Object.prototype.hasOwnProperty.call(ACTOR_IDS, name)) {
        return errorResult(
            `Unknown tool "${name}". Available tools: ${TOOL_DEFINITIONS.map((t) => t.name).join(', ')}.`,
        );
    }

    const actorId = ACTOR_IDS[name as keyof typeof ACTOR_IDS];
    const { timeoutSecs, payload } = splitTimeoutAndPayload(args);

    // Lightweight input guardrails before calling Apify so bad inputs fail fast with zero billable events
    if (name === 'verify_eu_trade_kyb') {
        if (!Array.isArray(payload.entities) || payload.entities.length === 0) {
            return errorResult(
                'verify_eu_trade_kyb requires a non-empty "entities" array (e.g. [{ "companyName": "SAP SE", "vatNumber": "DE143454214", "lei": "529900D6BF99LW9R2E68" }]).',
            );
        }
    } else if (name === 'monitor_api_mcp_changes') {
        if (!Array.isArray(payload.targets) || payload.targets.length === 0) {
            return errorResult(
                'monitor_api_mcp_changes requires a non-empty "targets" array with { name, type, url } entries.',
            );
        }
    } else if (name === 'audit_ai_geo_mcp_readiness') {
        const hasDomains = Array.isArray(payload.domains) && payload.domains.length > 0;
        const hasMcpServers = Array.isArray(payload.mcpServers) && payload.mcpServers.length > 0;
        if (!hasDomains && !hasMcpServers) {
            return errorResult(
                'audit_ai_geo_mcp_readiness requires at least one entry in "domains" (e.g. ["stripe.com"]) or "mcpServers".',
            );
        }
    } else if (name === 'enrich_eu_eprel_products') {
        const hasProducts = Array.isArray(payload.products) && payload.products.length > 0;
        const hasFeed = typeof payload.googleMerchantFeedUrl === 'string' && payload.googleMerchantFeedUrl.trim().length > 0;
        const hasShopify = typeof payload.shopifyStoreUrl === 'string' && payload.shopifyStoreUrl.trim().length > 0;
        if (!hasProducts && !hasFeed && !hasShopify) {
            return errorResult(
                'enrich_eu_eprel_products requires at least one of "products", "googleMerchantFeedUrl", or "shopifyStoreUrl".',
            );
        }
    } else if (name === 'monitor_medtech_pharma_recalls') {
        // Apply safe default enableEuEudamed: false if omitted, matching live Actor schema
        if (payload.enableEuEudamed === undefined) {
            payload.enableEuEudamed = false;
        }
    }

    try {
        const run = await client.runActorSyncGetDatasetItems(actorId, payload, {
            timeoutSecs,
        });
        const formatted = formatDatasetOutput(
            run.actorId,
            run.items,
            run.durationMs,
            options?.maxResultChars ?? MAX_RESULT_TEXT_CHARS,
        );
        return {
            content: [{ type: 'text', text: formatted }],
        };
    } catch (err: unknown) {
        if (err instanceof ApifyClientError) {
            return errorResult(err.message, {
                code: err.code,
                ...(err.statusCode !== undefined ? { statusCode: err.statusCode } : {}),
                ...(err.hint ? { hint: err.hint } : {}),
            });
        }
        const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err));
        return errorResult(`Unexpected error running "${name}": ${safeMsg}`);
    }
}
