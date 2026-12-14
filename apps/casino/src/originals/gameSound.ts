import { useSyncExternalStore } from "react";

type Effect = "click" | "tick" | "win" | "lose" | "explosion";
let enabled = false;
let context: AudioContext | undefined;
let output: GainNode | undefined;
let noise: AudioBuffer | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function unlock() {
	// Browsers require a gesture. Merely arriving in the lobby creates no audio device.
	if (!enabled) return;
	try {
		if (!context || context.state === "closed") {
			context = new AudioContext();
			output = context.createGain();
			output.connect(context.destination);
			output.gain.value = 0.34;
			noise = undefined;
		}
		if (context.state === "suspended")
			void context.resume().catch(() => {});
	} catch {
		/* Playing and verifying a round must also work without an audio device. */
	}
}

function toggle() {
	enabled = !enabled;
	if (enabled) unlock();
	if (context && output) {
		// A shared master gain silences even the tail of a cue already in progress.
		output.gain.cancelScheduledValues(context.currentTime);
		output.gain.setTargetAtTime(
			enabled ? 0.34 : 0,
			context.currentTime,
			0.008,
		);
	}
	for (const listener of listeners) listener();
}

export function playEffect(effect: Effect) {
	if (!enabled || !context || !output || context.state !== "running") return;
	const audio = context;
	const master = output;
	const now = audio.currentTime;
	function tone(
		frequency: number,
		end: number,
		delay: number,
		length: number,
		type: OscillatorType,
		level: number,
	) {
		const osc = audio.createOscillator(),
			gain = audio.createGain(),
			t = now + delay;
		osc.type = type;
		osc.frequency.setValueAtTime(frequency, t);
		osc.frequency.exponentialRampToValueAtTime(end, t + length);
		gain.gain.setValueAtTime(0.0001, t);
		gain.gain.exponentialRampToValueAtTime(level, t + 0.005);
		gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
		osc.connect(gain).connect(master);
		osc.onended = () => {
			osc.disconnect();
			gain.disconnect();
		};
		osc.start(t);
		osc.stop(t + length + 0.01);
	}
	switch (effect) {
		case "click":
			tone(750, 425, 0, 0.045, "sine", 0.11);
			break;
		case "tick":
			tone(1440, 870, 0, 0.055, "triangle", 0.11);
			break;
		case "win":
			[523.25, 659.25, 783.99, 1046.5].forEach((hz, i) =>
				tone(hz, hz * 1.002, i * 0.067, 0.17, "sine", 0.17),
			);
			break;
		case "lose":
			tone(222, 114, 0, 0.22, "triangle", 0.15);
			break;
		case "explosion": {
			tone(130, 35, 0, 0.42, "sine", 0.24);
			// Filtered, decaying noise makes an original impact. These samples never feed game RNG.
			if (!noise) {
				noise = audio.createBuffer(
					1,
					Math.ceil(audio.sampleRate * 0.34),
					audio.sampleRate,
				);
				const channel = noise.getChannelData(0);
				for (let n = 0; n < channel.length; n++)
					channel[n] =
						(Math.random() * 2 - 1) *
						Math.exp((-6 * n) / channel.length);
			}
			const hit = audio.createBufferSource(),
				filter = audio.createBiquadFilter(),
				gain = audio.createGain();
			hit.buffer = noise;
			filter.type = "lowpass";
			filter.frequency.setValueAtTime(1250, now);
			filter.frequency.exponentialRampToValueAtTime(90, now + 0.32);
			gain.gain.value = 0.25;
			hit.connect(filter).connect(gain).connect(master);
			hit.onended = () => {
				hit.disconnect();
				filter.disconnect();
				gain.disconnect();
			};
			hit.start(now);
			break;
		}
	}
}

export function useGameSound(_game?: string) {
	const sound = useSyncExternalStore(
		subscribe,
		() => enabled,
		() => false,
	);
	return { sound, toggle, unlock, play: playEffect };
}
