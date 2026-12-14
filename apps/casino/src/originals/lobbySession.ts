import { useEffect, useRef, useState } from "react";
import { games } from "./games";
import { walletId } from "./wallet-store";
import type { WalletSnapshot } from "./wallet";

type Visit = {
	owner: string;
	initialized: boolean;
	known: string[];
	rounds: number;
	netMinor: number;
	visibleMs: number;
};

const key = (owner: string) => "eatbet.arcade.visit.v2." + owner;
function readVisit(owner: string): Visit {
	try {
		const raw = JSON.parse(sessionStorage.getItem(key(owner)) || "null");
		if (
			raw?.owner === owner &&
			typeof raw.initialized === "boolean" &&
			Array.isArray(raw.known) &&
			raw.known.every((id: unknown) => typeof id === "string") &&
			Number.isSafeInteger(raw.rounds) &&
			raw.rounds >= 0 &&
			Number.isSafeInteger(raw.netMinor) &&
			Number.isFinite(raw.visibleMs) &&
			raw.visibleMs >= 0
		)
			return raw;
	} catch {
		/* A privacy setting can disable storage. The current visit still works. */
	}
	return {
		owner,
		initialized: false,
		known: [],
		rounds: 0,
		netMinor: 0,
		visibleMs: 0,
	};
}

function persist(visit: Visit) {
	try {
		sessionStorage.setItem(key(visit.owner), JSON.stringify(visit));
	} catch {
		/* Keep this visit in memory. */
	}
}

export function useLobbySession(wallet: WalletSnapshot) {
	const owner =
		wallet.walletStatus === "ready"
			? wallet.walletVersion === 1
				? "legacy"
				: walletId()
			: "";
	const current = useRef<Visit | null>(null);
	const [display, setDisplay] = useState<Visit | null>(null);
	useEffect(() => {
		if (!owner) return;
		const visit = readVisit(owner);
		current.current = visit;
		let visibleSince: number | null = document.hidden
			? null
			: performance.now();
		function checkpoint(visible: boolean, publish: boolean) {
			const now = performance.now();
			if (visibleSince !== null)
				visit.visibleMs += Math.max(0, now - visibleSince);
			visibleSince = visible ? now : null;
			persist(visit);
			if (publish) setDisplay({ ...visit });
		}
		const visibility = () => checkpoint(!document.hidden, true);
		const hide = () => checkpoint(false, false);
		const timer = window.setInterval(() => {
			if (!document.hidden) checkpoint(true, true);
		}, 15000);
		document.addEventListener("visibilitychange", visibility);
		window.addEventListener("pagehide", hide);
		window.addEventListener("pageshow", visibility);
		setDisplay({ ...visit });
		return () => {
			checkpoint(false, false);
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", visibility);
			window.removeEventListener("pagehide", hide);
			window.removeEventListener("pageshow", visibility);
			current.current = null;
		};
	}, [owner]);
	useEffect(() => {
		const visit = current.current;
		if (!visit || visit.owner !== owner) return;
		// Seed a fresh visit with existing receipt IDs. A refresh or wallet reset must not
		// count prior settlements a second time or turn a reset grant into a win.
		const known = new Set(visit.known);
		for (const block of [
			wallet,
			wallet.crash,
			wallet.dice,
			wallet.plinko,
		]) {
			for (const receipt of block.history) {
				if (known.has(receipt.roundId)) continue;
				known.add(receipt.roundId);
				if (visit.initialized) {
					visit.rounds++;
					visit.netMinor += receipt.payoutMinor - receipt.stakeMinor;
				}
			}
		}
		if (visit.initialized && visit.known.length === known.size) return;
		visit.initialized = true;
		visit.known = [...known];
		persist(visit);
		setDisplay({ ...visit });
	}, [owner, wallet]);
	const recent = games
		.map((game) => {
			const block =
				game.id === "mines"
					? wallet
					: wallet[game.id as "crash" | "dice" | "plinko"];
			return {
				game,
				time: block?.activeRound
					? Infinity
					: Date.parse(block?.history[0]?.finishedAt ?? ""),
			};
		})
		.filter((entry) => !Number.isNaN(entry.time))
		.sort((a, b) => b.time - a.time)
		.map((entry) => entry.game);
	const visit = display?.owner === owner ? display : null;
	const minutes = Math.floor((visit?.visibleMs ?? 0) / 60000);
	const time =
		minutes < 1
			? "<1 min"
			: minutes < 60
				? `${minutes} min`
				: `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
	return {
		recent: owner ? recent : [],
		time,
		rounds: visit?.rounds ?? 0,
		net: (visit?.netMinor ?? 0) / 100,
	};
}

export type LobbySession = ReturnType<typeof useLobbySession>;
