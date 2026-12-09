import { useEffect, useRef, useState } from "react";

type SoundEvent = "gem" | "mine" | "cashout";

export function useGameSound(game: string) {
	const soundKey = `eatbet.${game}.sound.v1`;
	const [sound, setSound] = useState(() => {
		try {
			return localStorage.getItem(soundKey) === "on";
		} catch {
			return false;
		}
	});
	const audio = useRef<AudioContext | null>(null);

	useEffect(
		() => () => {
			if (audio.current) void audio.current.close().catch(() => {});
		},
		[],
	);
	const unlock = () => {
		try {
			if (!audio.current || audio.current.state === "closed")
				audio.current = new AudioContext();
			if (audio.current.state === "suspended")
				void audio.current.resume().catch(() => {});
		} catch {
			/* Audio output is optional. */
		}
	};
	const toggle = () => {
		const next = !sound;
		if (next) unlock();
		setSound(next);
		try {
			localStorage.setItem(soundKey, next ? "on" : "off");
		} catch {
			/* The toggle still works for this visit. */
		}
	};
	const play = (event: SoundEvent) => {
		const context = audio.current;
		if (!sound || !context || context.state !== "running") return;
		const notes =
			event === "mine"
				? [116, 68]
				: event === "cashout"
					? [523, 659, 784]
					: [660, 990];
		notes.forEach((frequency, i) => {
			const start = context.currentTime + i * 0.065;
			const oscillator = context.createOscillator();
			const gain = context.createGain();
			oscillator.type = event === "mine" ? "triangle" : "sine";
			oscillator.frequency.setValueAtTime(frequency, start);
			oscillator.frequency.exponentialRampToValueAtTime(
				frequency * (event === "mine" ? 0.55 : 1.04),
				start + 0.14,
			);
			gain.gain.setValueAtTime(0.0001, start);
			gain.gain.exponentialRampToValueAtTime(0.085, start + 0.014);
			gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.21);
			oscillator.connect(gain).connect(context.destination);
			oscillator.start(start);
			oscillator.stop(start + 0.22);
			oscillator.onended = () => {
				oscillator.disconnect();
				gain.disconnect();
			};
		});
	};
	return { sound, toggle, unlock, play };
}

