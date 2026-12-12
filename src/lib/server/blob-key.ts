/** Where a blob lives in R2 (`blobs.ts`). Kept apart so code without the Workers env can use it. */
export const blobKey = (hash: string) => `blobs/${hash}`;
