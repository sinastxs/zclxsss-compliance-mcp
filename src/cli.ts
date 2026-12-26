#!/usr/bin/env node
import fs from 'node:fs';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { ApifyClient, clampTimeoutSecs } from './apifyClient.ts';
import { McpServer, SERVER_NAME, SERVER_VERSION } from './protocol.ts';

function printHelp(stdout: NodeJS.WritableStream): void {
    stdout.write(
        [
            `${SERVER_NAME} v${SERVER_VERSION}`,
            'Zero-dependency MCP server exposing all 5 live zclxsss Apify Store compliance & AI-readiness Actors + 1 offline EU ID preflight tool.',
            '',
            'USAGE:',
            '  zclxsss-compliance-mcp              Start stdio JSON-RPC 2.0 MCP server',
            '  zclxsss-compliance-mcp --self-test  Run offline protocol & tool handshake check',
            '  zclxsss-compliance-mcp --version    Print server version',
            '  zclxsss-compliance-mcp --help       Show this help message',
            '',
            'ENVIRONMENT:',
            '  APIFY_TOKEN         Your Apify Personal API token (https://console.apify.com/settings/integrations)',
            '  APIFY_TIMEOUT_SECS  Default Actor sync timeout in seconds (5–300, default: 120)',
            '  MCP_DEBUG           Set to "1" to write diagnostic logs to stderr (never stdout)',
            '',
            'TOOLS:',
            '  1. verify_eu_trade_kyb             -> zclxsss/eu-trade-kyb-verifier',
            '  2. monitor_api_mcp_changes         -> zclxsss/api-mcp-breaking-change-monitor',
            '  3. audit_ai_geo_mcp_readiness      -> zclxsss/ai-geo-mcp-readiness-auditor',
            '  4. enrich_eu_eprel_products        -> zclxsss/eu-eprel-merchant-compliance-enricher',
            '  5. monitor_medtech_pharma_recalls  -> zclxsss/medtech-pharma-regulatory-monitor',
            '  6. preflight_eu_ids_offline        -> Local zero-token EU VAT / EORI / LEI MOD-97 validator',
            '',
        ].join('\n'),
    );
}

export async function runSelfTest(): Promise<{
    ok: boolean;
    server: string;
    version: string;
    protocolVersion: string;
    toolCount: number;
    resourceCount: number;
    promptCount: number;
    offlinePreflightPassed: boolean;
}> {
    const server = new McpServer({
        apifyClient: new ApifyClient({ token: '' }),
    });

    const initResp = await server.handleRequest({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'self-test', version: '1.0.0' },
        },
    });
    if (!initResp || 'error' in initResp) {
        throw new Error('Self-test failed: initialize returned an error.');
    }
    const initResult = initResp.result as { protocolVersion: string };

    const pingResp = await server.handleRequest({ jsonrpc: '2.0', id: 2, method: 'ping' });
    if (!pingResp || 'error' in pingResp) {
        throw new Error('Self-test failed: ping returned an error.');
    }

    const toolsResp = await server.handleRequest({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    if (!toolsResp || 'error' in toolsResp) {
        throw new Error('Self-test failed: tools/list returned an error.');
    }
    const tools = (toolsResp.result as { tools: unknown[] }).tools;
    if (!Array.isArray(tools) || tools.length !== 6) {
        throw new Error(`Self-test failed: expected 6 tools, got ${Array.isArray(tools) ? tools.length : 0}.`);
    }

    const resourcesResp = await server.handleRequest({ jsonrpc: '2.0', id: 4, method: 'resources/list' });
    if (!resourcesResp || 'error' in resourcesResp) {
        throw new Error('Self-test failed: resources/list returned an error.');
    }
    const resources = (resourcesResp.result as { resources: unknown[] }).resources;

    const promptsResp = await server.handleRequest({ jsonrpc: '2.0', id: 5, method: 'prompts/list' });
    if (!promptsResp || 'error' in promptsResp) {
        throw new Error('Self-test failed: prompts/list returned an error.');
    }
    const prompts = (promptsResp.result as { prompts: unknown[] }).prompts;

    const preflightResp = await server.handleRequest({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
            name: 'preflight_eu_ids_offline',
            arguments: {
                vatNumber: 'DE143454214',
                eoriNumber: 'DE143454214',
                lei: '529900D6BF99LW9R2E68',
            },
        },
    });
    if (!preflightResp || 'error' in preflightResp) {
        throw new Error('Self-test failed: preflight_eu_ids_offline returned JSON-RPC error.');
    }
    const toolResult = preflightResp.result as {
        isError?: boolean;
        content: Array<{ type: string; text: string }>;
    };
    const parsedPreflight = JSON.parse(toolResult.content[0].text) as { allValid: boolean };
    if (toolResult.isError || !parsedPreflight.allValid) {
        throw new Error('Self-test failed: SAP SE offline preflight validation did not pass.');
    }

    return {
        ok: true,
        server: SERVER_NAME,
        version: SERVER_VERSION,
        protocolVersion: initResult.protocolVersion,
        toolCount: tools.length,
        resourceCount: resources.length,
        promptCount: prompts.length,
        offlinePreflightPassed: parsedPreflight.allValid,
    };
}

export async function runCli(
    argv: string[] = process.argv.slice(2),
    stdout: NodeJS.WritableStream = process.stdout,
    stderr: NodeJS.WritableStream = process.stderr,
): Promise<number> {
    if (argv.includes('--version') || argv.includes('-v')) {
        stdout.write(`${SERVER_NAME} ${SERVER_VERSION}\n`);
        return 0;
    }

    if (argv.includes('--help') || argv.includes('-h')) {
        printHelp(stdout);
        return 0;
    }

    if (argv.includes('--self-test')) {
        try {
            const report = await runSelfTest();
            stdout.write(`${JSON.stringify(report, null, 2)}\n`);
            return 0;
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            stderr.write(`${msg}\n`);
            return 1;
        }
    }

    const envTimeout = process.env.APIFY_TIMEOUT_SECS
        ? Number.parseInt(process.env.APIFY_TIMEOUT_SECS, 10)
        : undefined;

    const client = new ApifyClient({
        token: process.env.APIFY_TOKEN,
        timeoutSecs: clampTimeoutSecs(envTimeout),
    });

    const server = new McpServer({
        apifyClient: client,
    });
    server.startStdio(process.stdin, stdout, stderr);
    return -1; // Running indefinitely on stdio
}

function isMainModule(): boolean {
    if (!process.argv[1]) return false;
    try {
        return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
    } catch {
        return false;
    }
}

if (isMainModule()) {
    runCli()
        .then((code) => {
            if (code >= 0) {
                process.exitCode = code;
            }
        })
        .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            process.stderr.write(`[${SERVER_NAME}] fatal: ${msg}\n`);
            process.exitCode = 1;
        });
}
