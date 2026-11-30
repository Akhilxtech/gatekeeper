// import type { CodeChunk } from "@/features/reviews/types/review";
// import { getPineconeIndex } from "@/features/pinecone/client";

// const CONTEXT_RESULTS = 10;

// export function buildPrNamespace(repoFullName: string, prNumber: number) {
//     return `${repoFullName.replace("/", "--")}--pr-${prNumber}`;
// }

// export async function saveChunksToPinecone(
//     namespace: string,
//     chunks: CodeChunk[]
// ) {
//     const index = getPineconeIndex();

//     const records = chunks.map((chunk) => ({
//         id: chunk.id,
//         text: chunk.text,
//         filePath: chunk.filePath,
//     }));

//     // namespace() scopes vectors so this PR never mixes with repo-wide sync data
//     await index.namespace(namespace).upsertRecords({ records });
// }


import type { CodeChunk } from "@/features/reviews/types/review";
import { getPineconeIndex } from "@/features/pinecone/client";

const CONTEXT_RESULTS = 10;
const UPSERT_BATCH_SIZE = 90; // Pinecone limit is 96 records per upsert

export function buildPrNamespace(repoFullName: string, prNumber: number) {
    return `${repoFullName.replace("/", "--")}--pr-${prNumber}`;
}

export async function saveChunksToPinecone(
    namespace: string,
    chunks: CodeChunk[]
) {
    const index = getPineconeIndex();

    // empty text fails embedding, same filter as repo sync
    const validChunks = chunks.filter((chunk) => chunk.text.trim().length > 0);

    // namespace() scopes vectors so this PR never mixes with repo-wide sync data
    for (let start = 0; start < validChunks.length; start += UPSERT_BATCH_SIZE) {
        const records = validChunks
            .slice(start, start + UPSERT_BATCH_SIZE)
            .map((chunk) => ({
                id: chunk.id,
                text: chunk.text,
                filePath: chunk.filePath,
            }));

        await index.namespace(namespace).upsertRecords({ records });
    }
}

export async function searchPrContext(namespace: string, query: string) {
    const index = getPineconeIndex();

    const response = await index.namespace(namespace).searchRecords({
        query: { topK: CONTEXT_RESULTS, inputs: { text: query } },
    });

    const snippets: string[] = [];

    for (const hit of response.result.hits) {
        const fields = hit.fields as { text?: string; filePath?: string };
        if (!fields.text) {
            continue;
        }

        snippets.push(`File: ${fields.filePath}\n${fields.text}`);
    }

    return snippets;
}
