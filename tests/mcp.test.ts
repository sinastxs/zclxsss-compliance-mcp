import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';

import {
    ApifyClient,
    ApifyClientError,
    clampTimeoutSecs,
    redactSecrets,
} from '../src/apifyClient.ts';
import {
    JSON_RPC_ERRORS,
    McpServer,
    SERVER_NAME,
    SERVER_VERSION,
} from '../src/protocol.ts';
import { ACTOR_IDS, TOOL_DEFINITIONS } from '../src/tools.ts';
import { runCli, runSelfTest } from '../src/cli.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PKG_ROOT = path.resolve(__dirname, '..');

interface CapturedRequest {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
}

function createMockFetch(
    handler: (req: CapturedRequest, init?: RequestInit) => Response | Promise<Response>,
): { fetchImpl: typeof fetch; requests: CapturedRequest[] } {
    const requests: CapturedRequest[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        const headersObj: Record<string, string> = {};
        if (init?.headers) {
            const h = new Headers(init.headers);
            h.forEach((value, key) => {
                headersObj[key.toLowerCase()] = value;
            });
        }
        const rawBody = typeof init?.body === 'string' ? init.body : '{}';
        const parsedBody = JSON.parse(rawBody) as Record<string, unknown>;
        const captured: CapturedRequest = {
            url,
            method: init?.method ?? 'GET',
            headers: headersObj,
            body: parsedBody,
        };
        requests.push(captured);
        return handler(captured, init);
    };
    return { fetchImpl, requests };
}

test('JSON-RPC initialize negotiates 2025-03-26 and 2024-11-05, notifications return null, and ping succeeds', async () => {
    const server = new McpServer({ apifyClient: new ApifyClient({ token: '' }) });

    const init2025 = await server.handleRequest({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
    });
    assert.ok(init2025 && 'result' in init2025);
    const res2025 = init2025.result as {
        protocolVersion: string;
        serverInfo: { name: string; version: string };
        capabilities: { tools: unknown; resources: unknown; prompts: unknown };
    };
    assert.equal(res2025.protocolVersion, '2025-03-26');
    assert.equal(res2025.serverInfo.name, SERVER_NAME);
    assert.equal(res2025.serverInfo.version, SERVER_VERSION);
    assert.ok(res2025.capabilities.tools);
    assert.ok(res2025.capabilities.resources);
    assert.ok(res2025.capabilities.prompts);

    const init2024 = await server.handleRequest({
        jsonrpc: '2.0',
        id: 'init-2024',
        method: 'initialize',
        params: { protocolVersion: '2024-11-05' },
    });
    assert.ok(init2024 && 'result' in init2024);
    assert.equal((init2024.result as { protocolVersion: string }).protocolVersion, '2024-11-05');

    const initFallback = await server.handleRequest({
        jsonrpc: '2.0',
        id: 3,
        method: 'initialize',
        params: { protocolVersion: '2099-01-01' },
    });
    assert.ok(initFallback && 'result' in initFallback);
    assert.equal((initFallback.result as { protocolVersion: string }).protocolVersion, '2025-03-26');

    const notifResp = await server.handleRequest({
        jsonrpc: '2.0',
        method: 'notifications/initialized',
    });
    assert.equal(notifResp, null);

    const pingResp = await server.handleRequest({ jsonrpc: '2.0', id: 4, method: 'ping' });
    assert.deepEqual(pingResp, { jsonrpc: '2.0', id: 4, result: {} });
});

test('tools/list returns all 6 tools with valid JSON Schemas and MCP Tool Annotations', async () => {
    const server = new McpServer({ apifyClient: new ApifyClient({ token: '' }) });
    const resp = await server.handleRequest({ jsonrpc: '2.0', id: 10, method: 'tools/list' });
    assert.ok(resp && 'result' in resp);

    const tools = (resp.result as { tools: typeof TOOL_DEFINITIONS }).tools;
    assert.equal(tools.length, 6);

    const names = tools.map((t) => t.name);
    assert.deepEqual(names, [
        'verify_eu_trade_kyb',
        'monitor_api_mcp_changes',
        'audit_ai_geo_mcp_readiness',
        'enrich_eu_eprel_products',
        'monitor_medtech_pharma_recalls',
        'preflight_eu_ids_offline',
    ]);

    const statefulMonitors = new Set(['monitor_api_mcp_changes', 'monitor_medtech_pharma_recalls']);
    for (const tool of tools) {
        assert.equal(typeof tool.description, 'string');
        assert.ok(tool.description.length > 20);
        assert.equal(tool.inputSchema.type, 'object');
        assert.equal(typeof tool.inputSchema.properties, 'object');
        assert.equal(tool.annotations.destructiveHint, false);
        if (statefulMonitors.has(tool.name)) {
            assert.equal(tool.annotations.readOnlyHint, false);
            assert.equal(tool.annotations.idempotentHint, false);
        } else {
            assert.equal(tool.annotations.readOnlyHint, true);
            assert.equal(tool.annotations.idempotentHint, true);
        }
        if (tool.name === 'preflight_eu_ids_offline') {
            assert.equal(tool.annotations.openWorldHint, false);
        } else {
            assert.equal(tool.annotations.openWorldHint, true);
        }
    }

    // Verify MedTech schema keeps enableEuEudamed default false
    const medtechTool = tools.find((t) => t.name === 'monitor_medtech_pharma_recalls');
    assert.ok(medtechTool);
    const medtechProps = medtechTool.inputSchema.properties as Record<string, { default?: unknown }>;
    assert.equal(medtechProps.enableEuEudamed.default, false);
});

test('resources/list, resources/read, prompts/list, and prompts/get work cleanly', async () => {
    const server = new McpServer({ apifyClient: new ApifyClient({ token: '' }) });

    const resList = await server.handleRequest({ jsonrpc: '2.0', id: 20, method: 'resources/list' });
    assert.ok(resList && 'result' in resList);
    const resources = (resList.result as { resources: Array<{ uri: string }> }).resources;
    assert.equal(resources.length, 2);

    const catalogResp = await server.handleRequest({
        jsonrpc: '2.0',
        id: 21,
        method: 'resources/read',
        params: { uri: 'compliance://actors/catalog' },
    });
    assert.ok(catalogResp && 'result' in catalogResp);
    const catalogContents = (catalogResp.result as { contents: Array<{ text: string }> }).contents;
    const catalog = JSON.parse(catalogContents[0].text) as { actors: unknown[]; offlineTools: unknown[] };
    assert.equal(catalog.actors.length, 5);
    assert.equal(catalog.offlineTools.length, 1);

    const setupResp = await server.handleRequest({
        jsonrpc: '2.0',
        id: 22,
        method: 'resources/read',
        params: { uri: 'compliance://setup/apify-token' },
    });
    assert.ok(setupResp && 'result' in setupResp);
    assert.match(
        (setupResp.result as { contents: Array<{ text: string }> }).contents[0].text,
        /console\.apify\.com\/settings\/integrations/,
    );

    const promptsList = await server.handleRequest({ jsonrpc: '2.0', id: 23, method: 'prompts/list' });
    assert.ok(promptsList && 'result' in promptsList);
    const prompts = (promptsList.result as { prompts: Array<{ name: string }> }).prompts;
    assert.equal(prompts.length, 3);

    const promptGet = await server.handleRequest({
        jsonrpc: '2.0',
        id: 24,
        method: 'prompts/get',
        params: {
            name: 'eu-supplier-onboarding-kyb',
            arguments: { companyName: 'SAP SE', vatNumber: 'DE143454214', lei: '529900D6BF99LW9R2E68' },
        },
    });
    assert.ok(promptGet && 'result' in promptGet);
    const messages = (promptGet.result as { messages: Array<{ content: { text: string } }> }).messages;
    assert.match(messages[0].content.text, /SAP SE/);
    assert.match(messages[0].content.text, /DE143454214/);
});

test('preflight_eu_ids_offline validates SAP SE VAT/EORI/LEI MOD-97 and flags invalid LEI & EORI with zero token', async () => {
    const server = new McpServer({ apifyClient: new ApifyClient({ token: '' }) });

    // Valid SAP SE & Siemens LEI
    const validResp = await server.handleRequest({
        jsonrpc: '2.0',
        id: 30,
        method: 'tools/call',
        params: {
            name: 'preflight_eu_ids_offline',
            arguments: {
                entities: [
                    {
                        referenceId: 'SAP',
                        vatNumber: 'DE 143 454 214',
                        eoriNumber: 'DE143454214',
                        lei: '529900D6BF99LW9R2E68',
                    },
                    {
                        referenceId: 'SIEMENS',
                        vatNumber: 'DE129274202',
                        lei: 'W38RGI023J3WT1HWRP32',
                    },
                ],
            },
        },
    });
    assert.ok(validResp && 'result' in validResp);
    const validToolRes = validResp.result as { isError?: boolean; content: Array<{ text: string }> };
    assert.notEqual(validToolRes.isError, true);
    const validBody = JSON.parse(validToolRes.content[0].text) as {
        tokenRequired: boolean;
        allValid: boolean;
        results: Array<{
            referenceId: string;
            allValid: boolean;
            vat?: { normalized: string; valid: boolean; isViesMemberState: boolean };
            eori?: { normalized: string; valid: boolean; isEuEoriPrefix: boolean };
            lei?: { normalized: string; valid: boolean; validMod97Checksum: boolean };
        }>;
    };
    assert.equal(validBody.tokenRequired, false);
    assert.equal(validBody.allValid, true);
    assert.equal(validBody.results[0].vat?.normalized, 'DE143454214');
    assert.equal(validBody.results[0].vat?.valid, true);
    assert.equal(validBody.results[0].vat?.isViesMemberState, true);
    assert.equal(validBody.results[0].eori?.valid, true);
    assert.equal(validBody.results[0].lei?.valid, true);
    assert.equal(validBody.results[0].lei?.validMod97Checksum, true);
    assert.equal(validBody.results[1].lei?.validMod97Checksum, true);

    // Invalid LEI checksum & invalid EORI
    const invalidResp = await server.handleRequest({
        jsonrpc: '2.0',
        id: 31,
        method: 'tools/call',
        params: {
            name: 'preflight_eu_ids_offline',
            arguments: {
                vatNumber: 'DE123',
                eoriNumber: 'XX999999999999999999',
                lei: '529900D6BF99LW9R2E69', // flipped last check digit -> fails MOD-97
            },
        },
    });
    assert.ok(invalidResp && 'result' in invalidResp);
    const invalidBody = JSON.parse(
        (invalidResp.result as { content: Array<{ text: string }> }).content[0].text,
    ) as {
        allValid: boolean;
        results: Array<{
            vat: { valid: boolean };
            eori: { valid: boolean };
            lei: { validFormat: boolean; validMod97Checksum: boolean; valid: boolean };
        }>;
    };
    assert.equal(invalidBody.allValid, false);
    assert.equal(invalidBody.results[0].vat.valid, false);
    assert.equal(invalidBody.results[0].eori.valid, false);
    assert.equal(invalidBody.results[0].lei.validFormat, true);
    assert.equal(invalidBody.results[0].lei.validMod97Checksum, false);
    assert.equal(invalidBody.results[0].lei.valid, false);
});

test('all 5 Apify tools hit exact Apify v2 Actor URLs with Bearer auth (never query string) and mapped payloads', async () => {
    const fakeToken = 'apify_api_TESTSECRETTOKEN1234567890';
    const { fetchImpl, requests } = createMockFetch(async (req) => {
        return new Response(JSON.stringify([{ ok: true, actorUrl: req.url, received: req.body }]), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
        });
    });

    const server = new McpServer({
        apifyClient: new ApifyClient({ token: fakeToken, fetchImpl }),
    });

    const toolCalls: Array<{
        tool: keyof typeof ACTOR_IDS;
        args: Record<string, unknown>;
        expectedPayloadCheck: (body: Record<string, unknown>) => void;
    }> = [
        {
            tool: 'verify_eu_trade_kyb',
            args: {
                entities: [{ companyName: 'SAP SE', vatNumber: 'DE143454214', lei: '529900D6BF99LW9R2E68' }],
                enableSanctionsCheck: false,
                timeoutSecs: 90,
            },
            expectedPayloadCheck: (body) => {
                assert.ok(Array.isArray(body.entities));
                assert.equal(body.enableSanctionsCheck, false);
                assert.equal('timeoutSecs' in body, false);
            },
        },
        {
            tool: 'monitor_api_mcp_changes',
            args: {
                targets: [
                    {
                        id: 'petstore-openapi',
                        name: 'Swagger Petstore OpenAPI 3.0',
                        type: 'openapi',
                        url: 'https://petstore3.swagger.io/api/v3/openapi.json',
                    },
                ],
                notifyOn: 'BREAKING_ONLY',
            },
            expectedPayloadCheck: (body) => {
                assert.ok(Array.isArray(body.targets));
                assert.equal(body.notifyOn, 'BREAKING_ONLY');
            },
        },
        {
            tool: 'audit_ai_geo_mcp_readiness',
            args: {
                domains: ['stripe.com', 'anthropic.com'],
                checkLlmsFull: true,
            },
            expectedPayloadCheck: (body) => {
                assert.deepEqual(body.domains, ['stripe.com', 'anthropic.com']);
                assert.equal(body.checkLlmsFull, true);
            },
        },
        {
            tool: 'enrich_eu_eprel_products',
            args: {
                products: [{ sku: 'TYRE-MICHELIN-1375639', eprelId: '1375639', declaredEnergyClass: 'A' }],
                ficheLanguage: 'DE',
            },
            expectedPayloadCheck: (body) => {
                assert.ok(Array.isArray(body.products));
                assert.equal(body.ficheLanguage, 'DE');
            },
        },
        {
            tool: 'monitor_medtech_pharma_recalls',
            args: {
                enableUkMhra: true,
                enableHealthCanadaRecalls: true,
                keywords: ['insulin'],
            },
            expectedPayloadCheck: (body) => {
                assert.equal(body.enableUkMhra, true);
                assert.equal(body.enableEuEudamed, false);
                assert.deepEqual(body.keywords, ['insulin']);
            },
        },
    ];

    for (let i = 0; i < toolCalls.length; i++) {
        const tc = toolCalls[i];
        const resp = await server.handleRequest({
            jsonrpc: '2.0',
            id: 100 + i,
            method: 'tools/call',
            params: { name: tc.tool, arguments: tc.args },
        });

        assert.ok(resp && 'result' in resp);
        const toolResult = resp.result as { isError?: boolean; content: Array<{ text: string }> };
        assert.notEqual(toolResult.isError, true);

        const req = requests[i];
        const expectedActorId = ACTOR_IDS[tc.tool];
        assert.equal(req.method, 'POST');
        assert.ok(
            req.url.startsWith(`https://api.apify.com/v2/acts/${expectedActorId}/run-sync-get-dataset-items?`),
            `Unexpected URL: ${req.url}`,
        );
        assert.equal(req.url.includes(fakeToken), false, 'APIFY_TOKEN must never be in URL query params');
        assert.equal(req.url.includes('token='), false, 'token query param must not be used');
        assert.equal(req.headers.authorization, `Bearer ${fakeToken}`);
        tc.expectedPayloadCheck(req.body);

        const parsedText = JSON.parse(toolResult.content[0].text) as {
            actor: string;
            totalItems: number;
            truncated: boolean;
        };
        assert.equal(parsedText.actor, expectedActorId.replace('~', '/'));
        assert.equal(parsedText.totalItems, 1);
        assert.equal(parsedText.truncated, false);
    }

    // Verify timeout clamping query param on first call (90s)
    assert.match(requests[0].url, /timeout=90/);
    assert.equal(clampTimeoutSecs(1), 5);
    assert.equal(clampTimeoutSecs(999), 300);
    assert.equal(clampTimeoutSecs(undefined), 120);
});

test('dataset truncation protects LLM context when items exceed maxResultChars', async () => {
    const bigItems = Array.from({ length: 20 }, (_, idx) => ({
        index: idx,
        payload: 'X'.repeat(500),
    }));
    const { fetchImpl } = createMockFetch(
        () => new Response(JSON.stringify(bigItems), { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
    const server = new McpServer({
        apifyClient: new ApifyClient({ token: 'apify_api_validtoken', fetchImpl }),
        maxResultChars: 2000,
    });

    const resp = await server.handleRequest({
        jsonrpc: '2.0',
        id: 200,
        method: 'tools/call',
        params: {
            name: 'audit_ai_geo_mcp_readiness',
            arguments: { domains: ['stripe.com'] },
        },
    });
    assert.ok(resp && 'result' in resp);
    const text = (resp.result as { content: Array<{ text: string }> }).content[0].text;
    assert.ok(text.length <= 2000);
    const parsed = JSON.parse(text) as { totalItems: number; returnedItems: number; truncated: boolean };
    assert.equal(parsed.totalItems, 20);
    assert.ok(parsed.returnedItems < 20 && parsed.returnedItems > 0);
    assert.equal(parsed.truncated, true);
});

test('missing APIFY_TOKEN and HTTP 401/402/429 return actionable errors without leaking secrets', async () => {
    // Missing token
    const noTokenServer = new McpServer({ apifyClient: new ApifyClient({ token: '' }) });
    const missingResp = await noTokenServer.handleRequest({
        jsonrpc: '2.0',
        id: 300,
        method: 'tools/call',
        params: {
            name: 'verify_eu_trade_kyb',
            arguments: { entities: [{ vatNumber: 'DE143454214' }] },
        },
    });
    assert.ok(missingResp && 'result' in missingResp);
    const missingRes = missingResp.result as { isError?: boolean; content: Array<{ text: string }> };
    assert.equal(missingRes.isError, true);
    assert.match(missingRes.content[0].text, /console\.apify\.com\/settings\/integrations/);
    assert.match(missingRes.content[0].text, /preflight_eu_ids_offline/);

    // HTTP 401, 402, 429 + secret redaction check
    const secretToken = 'apify_api_SUPER_SECRET_SHOULD_NEVER_LEAK_987654';
    const statuses: Array<{ status: number; expectedCode: string }> = [
        { status: 401, expectedCode: 'UNAUTHORIZED' },
        { status: 402, expectedCode: 'PAYMENT_REQUIRED' },
        { status: 429, expectedCode: 'RATE_LIMITED' },
    ];

    for (const { status, expectedCode } of statuses) {
        const { fetchImpl } = createMockFetch(
            () =>
                new Response(
                    JSON.stringify({
                        error: {
                            type: 'upstream-error',
                            message: `Rejected Bearer ${secretToken} with token=${secretToken}`,
                        },
                    }),
                    { status, headers: { 'Content-Type': 'application/json' } },
                ),
        );
        const server = new McpServer({
            apifyClient: new ApifyClient({ token: secretToken, fetchImpl }),
        });
        const resp = await server.handleRequest({
            jsonrpc: '2.0',
            id: 300 + status,
            method: 'tools/call',
            params: {
                name: 'audit_ai_geo_mcp_readiness',
                arguments: { domains: ['stripe.com'] },
            },
        });
        assert.ok(resp && 'result' in resp);
        const toolRes = resp.result as { isError?: boolean; content: Array<{ text: string }> };
        assert.equal(toolRes.isError, true);
        assert.equal(toolRes.content[0].text.includes(secretToken), false, 'Secret token leaked into MCP response!');
        assert.match(toolRes.content[0].text, /\[REDACTED\]/);
        const parsedErr = JSON.parse(toolRes.content[0].text) as { code: string; statusCode: number };
        assert.equal(parsedErr.code, expectedCode);
        assert.equal(parsedErr.statusCode, status);
    }
});

test('network errors redact secrets, timeout aborts cleanly, and oversized responses are rejected', async () => {
    const customSecret = 'my_custom_nonstandard_secret_xyz123';

    // Network exception containing token
    const leakingFetch: typeof fetch = async () => {
        throw new Error(`Socket failed with Authorization Bearer ${customSecret} and ?token=${customSecret}`);
    };
    const leakClient = new ApifyClient({ token: customSecret, fetchImpl: leakingFetch });
    await assert.rejects(
        () => leakClient.runActorSyncGetDatasetItems('zclxsss~eu-trade-kyb-verifier', { entities: [] }),
        (err: unknown) => {
            assert.ok(err instanceof ApifyClientError);
            assert.equal(err.code, 'NETWORK_ERROR');
            assert.equal(err.message.includes(customSecret), false);
            return true;
        },
    );

    assert.equal(
        redactSecrets(`Bearer ${customSecret} apify_api_abc123`, customSecret).includes(customSecret),
        false,
    );

    // Timeout abort test (fast 30ms abort)
    const slowFetch: typeof fetch = async (_url, init) => {
        return new Promise<Response>((_resolve, reject) => {
            const signal = init?.signal;
            if (signal?.aborted) {
                reject(signal.reason ?? new Error('Aborted'));
                return;
            }
            signal?.addEventListener('abort', () => {
                const abortErr = new Error('The operation was aborted');
                abortErr.name = 'AbortError';
                reject(abortErr);
            });
        });
    };
    const timeoutClient = new ApifyClient({
        token: 'apify_api_timeout_test',
        fetchImpl: slowFetch,
        abortTimeoutMs: 30,
    });
    await assert.rejects(
        () => timeoutClient.runActorSyncGetDatasetItems('zclxsss~eu-trade-kyb-verifier', { entities: [] }),
        (err: unknown) => {
            assert.ok(err instanceof ApifyClientError);
            assert.equal(err.code, 'TIMEOUT');
            return true;
        },
    );

    // Oversized response rejected via Content-Length
    const hugeHeaderFetch: typeof fetch = async () =>
        new Response('[]', {
            status: 200,
            headers: { 'Content-Length': String(10 * 1024 * 1024) },
        });
    const smallLimitClient = new ApifyClient({
        token: 'apify_api_size_test',
        fetchImpl: hugeHeaderFetch,
        maxResponseBytes: 1024,
    });
    await assert.rejects(
        () => smallLimitClient.runActorSyncGetDatasetItems('zclxsss~eu-trade-kyb-verifier', { entities: [] }),
        (err: unknown) => {
            assert.ok(err instanceof ApifyClientError);
            assert.equal(err.code, 'RESPONSE_TOO_LARGE');
            return true;
        },
    );

    // Oversized response rejected via streaming chunks (no Content-Length header)
    const streamingHugeFetch: typeof fetch = async () => {
        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new TextEncoder().encode('A'.repeat(600)));
                controller.enqueue(new TextEncoder().encode('B'.repeat(600)));
                controller.close();
            },
        });
        return new Response(stream, { status: 200 });
    };
    const streamLimitClient = new ApifyClient({
        token: 'apify_api_stream_size_test',
        fetchImpl: streamingHugeFetch,
        maxResponseBytes: 1024,
    });
    await assert.rejects(
        () => streamLimitClient.runActorSyncGetDatasetItems('zclxsss~eu-trade-kyb-verifier', { entities: [] }),
        (err: unknown) => {
            assert.ok(err instanceof ApifyClientError);
            assert.equal(err.code, 'RESPONSE_TOO_LARGE');
            return true;
        },
    );
});

test('malformed JSON-RPC returns -32700, unknown method returns -32601, and unknown tool returns isError: true', async () => {
    const server = new McpServer({ apifyClient: new ApifyClient({ token: '' }) });

    const parseErr = await server.handleRawMessage('{not valid json');
    assert.ok(parseErr && 'error' in parseErr);
    assert.equal(parseErr.error.code, JSON_RPC_ERRORS.PARSE_ERROR);
    assert.equal(parseErr.id, null);

    const invalidReq = await server.handleRawMessage(JSON.stringify({ id: 1, method: 'ping' }));
    assert.ok(invalidReq && 'error' in invalidReq);
    assert.equal(invalidReq.error.code, JSON_RPC_ERRORS.INVALID_REQUEST);

    const methodNotFound = await server.handleRequest({ jsonrpc: '2.0', id: 2, method: 'nonexistent/method' });
    assert.ok(methodNotFound && 'error' in methodNotFound);
    assert.equal(methodNotFound.error.code, JSON_RPC_ERRORS.METHOD_NOT_FOUND);

    const unknownTool = await server.handleRequest({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'does_not_exist', arguments: {} },
    });
    assert.ok(unknownTool && 'result' in unknownTool);
    const unknownToolRes = unknownTool.result as { isError?: boolean; content: Array<{ text: string }> };
    assert.equal(unknownToolRes.isError, true);
    assert.match(unknownToolRes.content[0].text, /Unknown tool/);
});

test('stdio framing handles newline-delimited requests cleanly without writing logs to stdout', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const stderr = new PassThrough();
    const chunks: string[] = [];
    output.on('data', (chunk: Buffer) => chunks.push(chunk.toString('utf-8')));

    const server = new McpServer({ apifyClient: new ApifyClient({ token: '' }), debug: false });
    const rl = server.startStdio(input, output, stderr);

    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n`);
    input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    input.write(`{broken\n`);
    input.end();

    await new Promise<void>((resolve) => {
        rl.on('close', () => setTimeout(resolve, 25));
    });

    const lines = chunks.join('').trim().split('\n').map((l) => JSON.parse(l) as { id: unknown; result?: unknown; error?: { code: number } });
    assert.equal(lines.length, 2);
    assert.deepEqual(lines[0], { jsonrpc: '2.0', id: 1, result: {} });
    assert.equal(lines[1].error?.code, -32700);
});

test('CLI flags (--version, --help, --self-test) and distribution metadata files are valid', async () => {
    const out1 = new PassThrough();
    const buf1: string[] = [];
    out1.on('data', (c: Buffer) => buf1.push(c.toString('utf-8')));
    const code1 = await runCli(['--version'], out1, new PassThrough());
    assert.equal(code1, 0);
    assert.match(buf1.join(''), new RegExp(`${SERVER_NAME} ${SERVER_VERSION}`));

    const out2 = new PassThrough();
    const buf2: string[] = [];
    out2.on('data', (c: Buffer) => buf2.push(c.toString('utf-8')));
    const code2 = await runCli(['--help'], out2, new PassThrough());
    assert.equal(code2, 0);
    assert.match(buf2.join(''), /APIFY_TOKEN/);

    const selfTestReport = await runSelfTest();
    assert.equal(selfTestReport.ok, true);
    assert.equal(selfTestReport.toolCount, 6);
    assert.equal(selfTestReport.offlinePreflightPassed, true);

    // Validate JSON metadata files
    const jsonFiles = ['package.json', 'tsconfig.json', 'server.json', 'glama.json'];
    for (const file of jsonFiles) {
        const raw = await fs.readFile(path.join(PKG_ROOT, file), 'utf-8');
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        assert.equal(typeof parsed, 'object');
    }

    const pkg = JSON.parse(await fs.readFile(path.join(PKG_ROOT, 'package.json'), 'utf-8')) as {
        name: string;
        mcpName: string;
        dependencies: Record<string, string>;
        bin: Record<string, string>;
    };
    assert.equal(pkg.name, 'zclxsss-compliance-mcp');
    assert.equal(pkg.mcpName, 'io.github.sinastxs/compliance-mcp');
    assert.deepEqual(pkg.dependencies, {});
    assert.equal(pkg.bin['zclxsss-compliance-mcp'], './dist/cli.js');

    const serverJson = JSON.parse(await fs.readFile(path.join(PKG_ROOT, 'server.json'), 'utf-8')) as {
        name: string;
        description: string;
        packages: Array<{ registryType: string; identifier: string; transport: { type: string } }>;
    };
    assert.equal(serverJson.name, pkg.mcpName);
    assert.ok(serverJson.description.length <= 100);
    assert.equal(serverJson.packages[0].registryType, 'oci');
    assert.equal(serverJson.packages[0].identifier, 'ghcr.io/sinastxs/zclxsss-compliance-mcp:1.0.0');
    assert.equal(serverJson.packages[0].transport.type, 'stdio');

    const glama = JSON.parse(await fs.readFile(path.join(PKG_ROOT, 'glama.json'), 'utf-8')) as {
        maintainers: string[];
    };
    assert.deepEqual(glama.maintainers, ['sinastxs']);

    const smitheryYaml = await fs.readFile(path.join(PKG_ROOT, 'smithery.yaml'), 'utf-8');
    assert.match(smitheryYaml, /startCommand:/);
    assert.match(smitheryYaml, /type:\s*stdio/);
    assert.match(smitheryYaml, /apifyToken:/);
    assert.match(smitheryYaml, /timeoutSecs:/);
});

test('regression: secret crossing char 300 boundary is fully redacted without partial token leak', async () => {
    const boundarySecret = 'custom_secret_token_crossing_300_boundary_XYZ987654321';
    // "bad-req: " (9) + 275 'A' + " " (1) = 285; 54-char secret spans indices 285..339 (crossing 300)
    const prefix = 'A'.repeat(275);

    // Case 1: JSON error payload
    const { fetchImpl: jsonFetch } = createMockFetch(
        () =>
            new Response(
                JSON.stringify({
                    error: {
                        type: 'bad-req',
                        message: `${prefix} ${boundarySecret} trailing`,
                    },
                }),
                { status: 401, headers: { 'Content-Type': 'application/json' } },
            ),
    );
    const jsonClient = new ApifyClient({ token: boundarySecret, fetchImpl: jsonFetch });
    await assert.rejects(
        () => jsonClient.runActorSyncGetDatasetItems('zclxsss~eu-trade-kyb-verifier', { entities: [] }),
        (err: unknown) => {
            assert.ok(err instanceof ApifyClientError);
            assert.equal(err.code, 'UNAUTHORIZED');
            assert.equal(err.message.includes('custom_secret'), false, `Partial secret leaked: ${err.message}`);
            assert.equal(err.message.includes(boundarySecret), false);
            assert.match(err.message, /\[REDACTED\]/);
            return true;
        },
    );

    // Case 2: Non-JSON raw text error payload (secret spans indices 285..339 crossing 300)
    const rawPrefix = 'B'.repeat(285);
    const { fetchImpl: rawFetch } = createMockFetch(
        () =>
            new Response(`${rawPrefix}${boundarySecret} trailing`, {
                status: 500,
                headers: { 'Content-Type': 'text/plain' },
            }),
    );
    const rawClient = new ApifyClient({ token: boundarySecret, fetchImpl: rawFetch });
    await assert.rejects(
        () => rawClient.runActorSyncGetDatasetItems('zclxsss~eu-trade-kyb-verifier', { entities: [] }),
        (err: unknown) => {
            assert.ok(err instanceof ApifyClientError);
            assert.equal(err.code, 'UPSTREAM_ERROR');
            assert.equal(err.message.includes('custom_secret'), false, `Partial secret leaked: ${err.message}`);
            assert.equal(err.message.includes(boundarySecret), false);
            assert.match(err.message, /\[REDACTED\]/);
            return true;
        },
    );
});

test('regression: Object.prototype keys (toString, __proto__, constructor) are rejected cleanly as unknown tools', async () => {
    const server = new McpServer({ apifyClient: new ApifyClient({ token: 'apify_api_dummy' }) });

    for (const protoName of ['toString', '__proto__', 'constructor', 'valueOf']) {
        const resp = await server.handleRequest({
            jsonrpc: '2.0',
            id: `proto-${protoName}`,
            method: 'tools/call',
            params: { name: protoName, arguments: {} },
        });
        assert.ok(resp && 'result' in resp);
        const toolRes = resp.result as { isError?: boolean; content: Array<{ text: string }> };
        assert.equal(toolRes.isError, true);
        assert.match(toolRes.content[0].text, /Unknown tool/);
        assert.equal(toolRes.content[0].text.includes('[native code]'), false);
    }
});

test('regression: preflight_eu_ids_offline handles malformed non-object/non-string inputs without throwing', async () => {
    const server = new McpServer({ apifyClient: new ApifyClient({ token: '' }) });

    const resp = await server.handleRequest({
        jsonrpc: '2.0',
        id: 'malformed-preflight',
        method: 'tools/call',
        params: {
            name: 'preflight_eu_ids_offline',
            arguments: {
                entities: [null, { countryCode: 49, vatNumber: 123 }],
            },
        },
    });
    assert.ok(resp && 'result' in resp);
    const toolRes = resp.result as { isError?: boolean; content: Array<{ text: string }> };
    assert.notEqual(toolRes.isError, true);

    const parsed = JSON.parse(toolRes.content[0].text) as {
        checkedCount: number;
        allValid: boolean;
        results: Array<{ allValid: boolean; warnings: string[] }>;
    };
    assert.equal(parsed.checkedCount, 2);
    assert.equal(parsed.allValid, false);
    assert.equal(parsed.results[0].allValid, false);
    assert.ok(parsed.results[0].warnings.length > 0);
    assert.equal(parsed.results[1].allValid, false);
    assert.ok(parsed.results[1].warnings.some((w) => w.includes('countryCode')));
    assert.ok(parsed.results[1].warnings.some((w) => w.includes('vatNumber')));
});

test('regression: stalled response body stream aborts on timeout with TIMEOUT (408)', async () => {
    const stalledBodyFetch: typeof fetch = async () => {
        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new TextEncoder().encode('[{"partial":'));
                // Never closes and never emits another chunk -> stalls body read
            },
        });
        return new Response(stream, {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    };

    const client = new ApifyClient({
        token: 'apify_api_stalled_body_test',
        fetchImpl: stalledBodyFetch,
        abortTimeoutMs: 40,
    });

    await assert.rejects(
        () => client.runActorSyncGetDatasetItems('zclxsss~eu-trade-kyb-verifier', { entities: [] }),
        (err: unknown) => {
            assert.ok(err instanceof ApifyClientError);
            assert.equal(err.code, 'TIMEOUT');
            assert.equal(err.statusCode, 408);
            return true;
        },
    );
});
