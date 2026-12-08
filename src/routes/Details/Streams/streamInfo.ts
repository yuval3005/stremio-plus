// Parses the free-text name/description that torrent addons put on a stream
// so the picker can filter and sort on seeders, quality, size and source.
// Addons don't share a format, so everything here is best-effort: when a value
// can't be found it is null and the stream is never hidden because of it.

type StreamLike = {
    name?: string,
    description?: string,
    infoHash?: string,
};

type Resolution = '4k' | '1080p' | '720p' | 'sd';

type StreamInfo = {
    isTorrent: boolean,
    seeders: number | null,
    resolution: Resolution | null,
    sizeBytes: number | null,
    serviceTag: string | null,
};

const RESOLUTION_ORDER: Resolution[] = ['4k', '1080p', '720p', 'sd'];

// Tags for streaming-service rips. Matched as whole tokens in the stream text.
// Case-sensitive tags are short ones that would otherwise match normal words.
const SERVICE_TAGS_INSENSITIVE = [
    'ATVP', 'AMZN', 'DSNP', 'HMAX', 'PCOK', 'HULU', 'PMTP', 'STAN', 'CRAV',
    'Apple TV+', 'AppleTV+', 'AppleTV', 'Apple TV', 'Netflix', 'Disney+', 'Amazon Prime',
];
const SERVICE_TAGS_SENSITIVE = ['NF', 'MAX', 'iT', 'ATV+', 'DSNP'];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const boundaries = '(^|[\\s._\\-\\[\\(\\|/,])';
const boundariesEnd = '($|[\\s._\\-\\]\\)\\|/,])';

const buildTagRegExp = (tags: string[], flags: string) =>
    new RegExp(`${boundaries}(${tags.map(escapeRegExp).join('|')})${boundariesEnd}`, flags);

const SERVICE_INSENSITIVE_RE = buildTagRegExp(SERVICE_TAGS_INSENSITIVE, 'i');
const SERVICE_SENSITIVE_RE = buildTagRegExp(SERVICE_TAGS_SENSITIVE, '');

const SEEDERS_RES = [
    /👤\s*(\d+)/u,
    /\bseed(?:er)?s?\s*[:=]?\s*(\d+)/i,
    /\bS\s*[:=]\s*(\d+)/,
    /(\d+)\s*seed(?:er)?s?\b/i,
];

const SIZE_RE = /(\d+(?:[.,]\d+)?)\s*(TB|GB|MB|KB)\b/i;
const SIZE_MULTIPLIERS: Record<string, number> = {
    KB: 1024,
    MB: 1024 ** 2,
    GB: 1024 ** 3,
    TB: 1024 ** 4,
};

const parseResolution = (text: string): Resolution | null => {
    if (/\b(4k|2160p|uhd)\b/i.test(text)) return '4k';
    if (/\b1080p\b/i.test(text)) return '1080p';
    if (/\b720p\b/i.test(text)) return '720p';
    if (/\b(480p|576p|360p|dvdrip|dvd|cam|hdcam|telesync|ts)\b/i.test(text)) return 'sd';
    return null;
};

const parseSeeders = (text: string): number | null => {
    for (const re of SEEDERS_RES) {
        const match = re.exec(text);
        if (match) {
            return parseInt(match[1], 10);
        }
    }
    return null;
};

const parseSize = (text: string): number | null => {
    const match = SIZE_RE.exec(text);
    if (!match) return null;
    const value = parseFloat(match[1].replace(',', '.'));
    return Number.isFinite(value) ? Math.round(value * SIZE_MULTIPLIERS[match[2].toUpperCase()]) : null;
};

const parseServiceTag = (text: string): string | null => {
    const match = SERVICE_INSENSITIVE_RE.exec(text) ?? SERVICE_SENSITIVE_RE.exec(text);
    return match ? match[2] : null;
};

const getStreamInfo = (stream: StreamLike): StreamInfo => {
    const text = `${stream.name ?? ''}\n${stream.description ?? ''}`;
    return {
        isTorrent: typeof stream.infoHash === 'string',
        seeders: parseSeeders(text),
        resolution: parseResolution(text),
        sizeBytes: parseSize(text),
        serviceTag: parseServiceTag(text),
    };
};

type StreamFilters = {
    minSeeders: number,
    hideServiceRips: boolean,
    resolutions: Resolution[],
    sort: 'default' | 'seeders' | 'size' | 'quality',
};

const DEFAULT_FILTERS: StreamFilters = {
    minSeeders: 2,
    hideServiceRips: true,
    resolutions: [],
    sort: 'default',
};

const passesFilters = (info: StreamInfo, filters: StreamFilters): boolean => {
    if (filters.minSeeders > 0 && info.isTorrent && info.seeders !== null && info.seeders < filters.minSeeders) {
        return false;
    }
    if (filters.hideServiceRips && info.serviceTag !== null) {
        return false;
    }
    if (filters.resolutions.length > 0 && info.resolution !== null && !filters.resolutions.includes(info.resolution)) {
        return false;
    }
    return true;
};

const compareBy = (sort: StreamFilters['sort']) => (a: StreamInfo, b: StreamInfo): number => {
    switch (sort) {
        case 'seeders':
            return (b.seeders ?? -1) - (a.seeders ?? -1);
        case 'size':
            return (b.sizeBytes ?? -1) - (a.sizeBytes ?? -1);
        case 'quality': {
            const rank = (info: StreamInfo) => info.resolution === null ? RESOLUTION_ORDER.length : RESOLUTION_ORDER.indexOf(info.resolution);
            return rank(a) - rank(b) || (b.seeders ?? -1) - (a.seeders ?? -1);
        }
        default:
            return 0;
    }
};

// Rough "best pick" score: prefers 1080p, healthy seeders, and sane file sizes.
const RESOLUTION_BONUS: Record<Resolution, number> = { '1080p': 40, '4k': 25, '720p': 15, 'sd': 0 };
const bestPickScore = (info: StreamInfo): number | null => {
    if (!info.isTorrent || info.seeders === null || info.seeders < 2) return null;
    let score = (info.resolution ? RESOLUTION_BONUS[info.resolution] : 10) + Math.log2(info.seeders + 1) * 10;
    if (info.sizeBytes !== null && info.sizeBytes > 15 * 1024 ** 3) score -= 15;
    return score;
};

export type { Resolution, StreamInfo, StreamFilters, StreamLike };
export { bestPickScore, DEFAULT_FILTERS, RESOLUTION_ORDER, getStreamInfo, passesFilters, compareBy };
