export function fairBlockMessage(
	domain: string,
	clientSeed: string,
	nonce: number,
	block: number,
): string;
export function commitServerSeed(serverSeed: string): Promise<string>;
export function createFairBlockReader(
	domain: string,
	serverSeed: string,
	clientSeed: string,
	nonce: number,
): Promise<(block: number) => Promise<Uint8Array>>;
