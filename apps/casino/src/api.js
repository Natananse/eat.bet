export async function api(path, body, key) {
	let response;
	try {
		response = await fetch(`/api${path}`, {
			method: body === undefined ? "GET" : "POST",
			credentials: "same-origin",
			headers: {
				...(body === undefined
					? {}
					: { "Content-Type": "application/json" }),
				...(key ? { "Idempotency-Key": key } : {}),
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		});
	} catch {
		throw new Error(
			"Connection interrupted. Reconnect and retry the same request.",
		);
	}
	const data = await response.json().catch(() => null);
	if (!response.ok || data === null) {
		const error = new Error(
			data?.error || "The server is unavailable. Please try again.",
		);
		error.status = response.status;
		throw error;
	}
	return data;
}
