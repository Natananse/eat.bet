const encoder = new TextEncoder();

// A versioned game domain keeps two games with identical seeds and nonce
// on independent HMAC streams. JSON preserves the boundaries between fields.
export function fairBlockMessage(domain, clientSeed, nonce, block) {
	return JSON.stringify([domain, clientSeed, nonce, block]);
}

// Hash the literal hex text. Decoding it to binary would change every saved receipt.
export async function commitServerSeed(serverSeed) {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		encoder.encode(serverSeed),
	);
	return Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
}

export async function createFairBlockReader(
	domain,
	serverSeed,
	clientSeed,
	nonce,
) {
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(serverSeed),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	return async (block) => {
		const message = fairBlockMessage(domain, clientSeed, nonce, block);
		const digest = await crypto.subtle.sign(
			"HMAC",
			key,
			encoder.encode(message),
		);
		return new Uint8Array(digest);
	};
}
