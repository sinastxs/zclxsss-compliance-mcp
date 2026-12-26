export const VIES_MEMBER_STATES = new Set<string>([
    'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'EL', 'ES',
    'FI', 'FR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT',
    'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'XI',
]);

export const EU_EORI_PREFIXES = new Set<string>([
    'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI',
    'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT',
    'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'XI',
]);

/**
 * Official EU VIES VAT syntax patterns (number portion after 2-letter prefix),
 * plus UK (GB) post-Brexit VAT format for helpful guidance.
 */
const VAT_PATTERNS: Record<string, RegExp> = {
    AT: /^U\d{8}$/,
    BE: /^[01]\d{9}$/,
    BG: /^\d{9,10}$/,
    CY: /^\d{8}[A-Z]$/,
    CZ: /^\d{8,10}$/,
    DE: /^\d{9}$/,
    DK: /^\d{8}$/,
    EE: /^\d{9}$/,
    EL: /^\d{9}$/,
    ES: /^[A-Z0-9]\d{7}[A-Z0-9]$/,
    FI: /^\d{8}$/,
    FR: /^[A-Z0-9]{2}\d{9}$/,
    GB: /^(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/,
    HR: /^\d{11}$/,
    HU: /^\d{8}$/,
    IE: /^(\d{7}[A-Z]{1,2}|\d[A-Z+*]\d{5}[A-Z])$/,
    IT: /^\d{11}$/,
    LT: /^(\d{9}|\d{12})$/,
    LU: /^\d{8}$/,
    LV: /^\d{11}$/,
    MT: /^\d{8}$/,
    NL: /^\d{9}B\d{2}$/,
    PL: /^\d{10}$/,
    PT: /^\d{9}$/,
    RO: /^\d{2,10}$/,
    SE: /^\d{12}$/,
    SI: /^\d{8}$/,
    SK: /^\d{10}$/,
    XI: /^(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/,
};

export interface OfflineEntityInput {
    referenceId?: string;
    countryCode?: string;
    vatNumber?: string;
    eoriNumber?: string;
    lei?: string;
}

export interface VatCheckResult {
    raw: string;
    normalized: string | null;
    countryCode: string | null;
    numberPart: string | null;
    valid: boolean;
    isViesMemberState: boolean;
    isGbPostBrexit: boolean;
    reason?: string;
}

export interface EoriCheckResult {
    raw: string;
    normalized: string | null;
    countryCode: string | null;
    valid: boolean;
    isEuEoriPrefix: boolean;
    isGbPostBrexit: boolean;
    reason?: string;
}

export interface LeiCheckResult {
    raw: string;
    normalized: string | null;
    validFormat: boolean;
    validMod97Checksum: boolean;
    valid: boolean;
    louPrefix: string | null;
    checkDigits: string | null;
    reason?: string;
}

export interface OfflineEntityValidationResult {
    referenceId?: string;
    allValid: boolean;
    vat?: VatCheckResult;
    eori?: EoriCheckResult;
    lei?: LeiCheckResult;
    warnings: string[];
}

export interface OfflinePreflightSummary {
    mode: 'offline_preflight';
    tokenRequired: false;
    checkedCount: number;
    allValid: boolean;
    results: OfflineEntityValidationResult[];
    nextStep: string;
}

function normalizeViesCountry(code?: unknown): string | null {
    if (typeof code !== 'string' || !code) return null;
    const cleaned = code.trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (cleaned.length !== 2) return null;
    if (cleaned === 'GR') return 'EL';
    return cleaned;
}

export function validateVatOffline(
    rawVat: string,
    fallbackCountry?: string,
): VatCheckResult {
    if (typeof rawVat !== 'string') {
        return {
            raw: String(rawVat),
            normalized: null,
            countryCode: null,
            numberPart: null,
            valid: false,
            isViesMemberState: false,
            isGbPostBrexit: false,
            reason: 'VAT number must be a string.',
        };
    }
    const compact = rawVat.trim().toUpperCase().replace(/[\s.\-_/]/g, '');
    if (!compact) {
        return {
            raw: rawVat,
            normalized: null,
            countryCode: null,
            numberPart: null,
            valid: false,
            isViesMemberState: false,
            isGbPostBrexit: false,
            reason: 'VAT number is empty.',
        };
    }

    let countryCode: string | null = null;
    let numberPart = compact;

    if (/^[A-Z]{2}/.test(compact)) {
        countryCode = normalizeViesCountry(compact.slice(0, 2));
        numberPart = compact.slice(2);
    } else if (fallbackCountry) {
        countryCode = normalizeViesCountry(fallbackCountry);
    }

    if (!countryCode) {
        return {
            raw: rawVat,
            normalized: null,
            countryCode: null,
            numberPart: null,
            valid: false,
            isViesMemberState: false,
            isGbPostBrexit: false,
            reason: 'Missing 2-letter country prefix (e.g. "DE143454214") and no fallback countryCode supplied.',
        };
    }

    const normalized = `${countryCode}${numberPart}`;
    const isViesMemberState = VIES_MEMBER_STATES.has(countryCode);
    const isGbPostBrexit = countryCode === 'GB';
    const pattern = VAT_PATTERNS[countryCode];

    if (!pattern) {
        return {
            raw: rawVat,
            normalized,
            countryCode,
            numberPart,
            valid: false,
            isViesMemberState,
            isGbPostBrexit,
            reason: `Unsupported EU/UK VAT country prefix "${countryCode}".`,
        };
    }

    if (!pattern.test(numberPart)) {
        return {
            raw: rawVat,
            normalized,
            countryCode,
            numberPart,
            valid: false,
            isViesMemberState,
            isGbPostBrexit,
            reason: `VAT number part "${numberPart}" does not match official ${countryCode} syntax.`,
        };
    }

    return {
        raw: rawVat,
        normalized,
        countryCode,
        numberPart,
        valid: true,
        isViesMemberState,
        isGbPostBrexit,
        reason: isGbPostBrexit
            ? 'Valid UK (GB) VAT format. Note: post-Brexit GB VAT numbers are outside EU VIES (use XI for Northern Ireland).'
            : undefined,
    };
}

export function validateEoriOffline(rawEori: string): EoriCheckResult {
    if (typeof rawEori !== 'string') {
        return {
            raw: String(rawEori),
            normalized: null,
            countryCode: null,
            valid: false,
            isEuEoriPrefix: false,
            isGbPostBrexit: false,
            reason: 'EORI number must be a string.',
        };
    }
    const normalized = rawEori.trim().toUpperCase().replace(/[\s.\-_]/g, '');
    if (!normalized) {
        return {
            raw: rawEori,
            normalized: null,
            countryCode: null,
            valid: false,
            isEuEoriPrefix: false,
            isGbPostBrexit: false,
            reason: 'EORI number is empty.',
        };
    }

    const validFormat = /^[A-Z]{2}[A-Z0-9]{1,15}$/.test(normalized);
    if (!validFormat) {
        return {
            raw: rawEori,
            normalized,
            countryCode: normalized.length >= 2 && /^[A-Z]{2}/.test(normalized) ? normalized.slice(0, 2) : null,
            valid: false,
            isEuEoriPrefix: false,
            isGbPostBrexit: false,
            reason: 'EORI must start with a 2-letter ISO country code followed by 1 to 15 alphanumeric characters.',
        };
    }

    const countryCode = normalized.slice(0, 2);
    const isEuEoriPrefix = EU_EORI_PREFIXES.has(countryCode);
    const isGbPostBrexit = countryCode === 'GB';

    if (!isEuEoriPrefix && !isGbPostBrexit) {
        return {
            raw: rawEori,
            normalized,
            countryCode,
            valid: false,
            isEuEoriPrefix,
            isGbPostBrexit,
            reason: `Prefix "${countryCode}" is not a recognized EU member state or UK (GB/XI) EORI issuer.`,
        };
    }

    if (isGbPostBrexit && !/^GB\d{12}(\d{3})?$/.test(normalized)) {
        return {
            raw: rawEori,
            normalized,
            countryCode,
            valid: false,
            isEuEoriPrefix,
            isGbPostBrexit,
            reason: 'UK GB EORI numbers must be "GB" followed by 12 or 15 digits.',
        };
    }

    return {
        raw: rawEori,
        normalized,
        countryCode,
        valid: true,
        isEuEoriPrefix,
        isGbPostBrexit,
        reason: isGbPostBrexit
            ? 'Valid UK (GB) EORI format. Verified via UK HMRC rather than EU EOS.'
            : undefined,
    };
}

/**
 * ISO 17442 / ISO 7064 MOD 97-10 checksum for 20-character LEI codes.
 * Letters A-Z map to 10-35; the resulting decimal integer mod 97 must equal 1.
 */
export function verifyLeiMod97(normalizedLei: string): boolean {
    if (!/^[0-9A-Z]{18}[0-9]{2}$/.test(normalizedLei)) {
        return false;
    }

    let remainder = 0;
    for (let i = 0; i < normalizedLei.length; i++) {
        const code = normalizedLei.charCodeAt(i);
        if (code >= 48 && code <= 57) {
            remainder = (remainder * 10 + (code - 48)) % 97;
        } else if (code >= 65 && code <= 90) {
            const val = code - 55; // A=10 .. Z=35
            remainder = (remainder * 100 + val) % 97;
        } else {
            return false;
        }
    }
    return remainder === 1;
}

export function validateLeiOffline(rawLei: string): LeiCheckResult {
    if (typeof rawLei !== 'string') {
        return {
            raw: String(rawLei),
            normalized: null,
            validFormat: false,
            validMod97Checksum: false,
            valid: false,
            louPrefix: null,
            checkDigits: null,
            reason: 'LEI must be a string.',
        };
    }
    const normalized = rawLei.trim().toUpperCase().replace(/[\s\-]/g, '');
    if (!normalized) {
        return {
            raw: rawLei,
            normalized: null,
            validFormat: false,
            validMod97Checksum: false,
            valid: false,
            louPrefix: null,
            checkDigits: null,
            reason: 'LEI is empty.',
        };
    }

    const validFormat = /^[0-9A-Z]{18}[0-9]{2}$/.test(normalized);
    if (!validFormat) {
        return {
            raw: rawLei,
            normalized,
            validFormat: false,
            validMod97Checksum: false,
            valid: false,
            louPrefix: normalized.length >= 4 ? normalized.slice(0, 4) : null,
            checkDigits: normalized.length >= 2 ? normalized.slice(-2) : null,
            reason: 'LEI must be exactly 20 alphanumeric characters ending in 2 numeric ISO 17442 check digits.',
        };
    }

    const validMod97Checksum = verifyLeiMod97(normalized);
    return {
        raw: rawLei,
        normalized,
        validFormat: true,
        validMod97Checksum,
        valid: validMod97Checksum,
        louPrefix: normalized.slice(0, 4),
        checkDigits: normalized.slice(18, 20),
        reason: validMod97Checksum
            ? undefined
            : 'ISO 17442 MOD-97 check digits are invalid (expected remainder 1 mod 97).',
    };
}

export function validateEuIdentifiersOffline(
    input: OfflineEntityInput & { entities?: OfflineEntityInput[] },
): OfflinePreflightSummary {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new Error(
            'Provide at least one identifier (vatNumber, eoriNumber, or lei) or a non-empty entities array.',
        );
    }

    const targets: unknown[] = [];

    if (Array.isArray(input.entities) && input.entities.length > 0) {
        targets.push(...input.entities);
    }

    const hasPresentValue = (val: unknown): boolean =>
        typeof val === 'string' ? val.length > 0 : val !== undefined && val !== null;

    if (
        hasPresentValue(input.vatNumber) ||
        hasPresentValue(input.eoriNumber) ||
        hasPresentValue(input.lei)
    ) {
        targets.push({
            referenceId: input.referenceId,
            countryCode: input.countryCode,
            vatNumber: input.vatNumber,
            eoriNumber: input.eoriNumber,
            lei: input.lei,
        });
    }

    if (targets.length === 0) {
        throw new Error(
            'Provide at least one identifier (vatNumber, eoriNumber, or lei) or a non-empty entities array.',
        );
    }

    const results: OfflineEntityValidationResult[] = targets.map((rawEntity) => {
        const warnings: string[] = [];

        if (!rawEntity || typeof rawEntity !== 'object' || Array.isArray(rawEntity)) {
            return {
                allValid: false,
                warnings: ['Entity entry must be a JSON object.'],
            };
        }

        const entity = rawEntity as Record<string, unknown>;
        let allValid = true;

        let countryCode: string | undefined;
        if (entity.countryCode !== undefined && entity.countryCode !== null) {
            if (typeof entity.countryCode === 'string') {
                countryCode = entity.countryCode;
            } else {
                allValid = false;
                warnings.push('countryCode must be a string.');
            }
        }

        let vat: VatCheckResult | undefined;
        if (entity.vatNumber !== undefined && entity.vatNumber !== null) {
            if (typeof entity.vatNumber === 'string') {
                if (entity.vatNumber.trim().length > 0) {
                    vat = validateVatOffline(entity.vatNumber, countryCode);
                }
            } else {
                allValid = false;
                warnings.push('vatNumber must be a string.');
            }
        }
        if (vat) {
            if (!vat.valid) allValid = false;
            if (vat.isGbPostBrexit) {
                warnings.push('GB VAT numbers are post-Brexit and outside EU VIES.');
            }
        }

        let eori: EoriCheckResult | undefined;
        if (entity.eoriNumber !== undefined && entity.eoriNumber !== null) {
            if (typeof entity.eoriNumber === 'string') {
                if (entity.eoriNumber.trim().length > 0) {
                    eori = validateEoriOffline(entity.eoriNumber);
                }
            } else {
                allValid = false;
                warnings.push('eoriNumber must be a string.');
            }
        }
        if (eori) {
            if (!eori.valid) allValid = false;
            if (eori.isGbPostBrexit) {
                warnings.push('GB EORI numbers are issued by UK HMRC rather than EU EOS.');
            }
        }

        let lei: LeiCheckResult | undefined;
        if (entity.lei !== undefined && entity.lei !== null) {
            if (typeof entity.lei === 'string') {
                if (entity.lei.trim().length > 0) {
                    lei = validateLeiOffline(entity.lei);
                }
            } else {
                allValid = false;
                warnings.push('lei must be a string.');
            }
        }
        if (lei && !lei.valid) {
            allValid = false;
        }

        if (!vat && !eori && !lei && warnings.length === 0) {
            allValid = false;
            warnings.push('Entity contained no vatNumber, eoriNumber, or lei to validate.');
        }

        const referenceId =
            typeof entity.referenceId === 'string' && entity.referenceId.length > 0
                ? entity.referenceId
                : undefined;

        return {
            ...(referenceId ? { referenceId } : {}),
            allValid,
            ...(vat ? { vat } : {}),
            ...(eori ? { eori } : {}),
            ...(lei ? { lei } : {}),
            warnings,
        };
    });

    const overallValid = results.every((r) => r.allValid);

    return {
        mode: 'offline_preflight',
        tokenRequired: false,
        checkedCount: results.length,
        allValid: overallValid,
        results,
        nextStep:
            'Format & checksum preflight passed locally. For live official EU VIES VAT consultation proofs, EU EORI customs status, GLEIF LEI legal entity details, and optional OFAC SDN screening, call verify_eu_trade_kyb with an APIFY_TOKEN.',
    };
}
