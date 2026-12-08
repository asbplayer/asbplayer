import { buildAnkiCachePipeline } from './dictionary-db-anki';
import { buildWaniKaniCachePipeline } from './dictionary-db-wanikani';
import type { DictionaryCachePipelines } from './dictionary-db';

export * from './dictionary-db';
export * from './dictionary-db-anki';
export * from './dictionary-db-wanikani';
export * from './dictionary-provider';

export const defaultDictionaryCachePipelines: DictionaryCachePipelines = {
    buildAnkiCache: buildAnkiCachePipeline,
    buildWaniKaniCache: buildWaniKaniCachePipeline,
};
