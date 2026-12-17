import { useState } from "react";
import { ArrowUpRight, Play, RotateCw, X } from "lucide-react";
import { footballDemos } from "../../shared/game-frames.mjs";
import { GameFrame } from "../ProviderGame.jsx";
import "./virtual-football.css";

const providers = [
	{
		name: "Sportradar",
		detail: "Playradar leagues and cups",
		hint: "Playradar may label demo matches “Real Play”.",
		url: footballDemos.playradar,
	},
	{
		name: "GoldenRace",
		detail: "Scheduled and instant matches",
		hint: "Choose Football, then select a league or tournament.",
		url: footballDemos.goldenrace,
		mobileUrl: footballDemos.goldenraceMobile,
	},
];

type Provider = (typeof providers)[number];

export function VirtualFootball() {
	const [demo, setDemo] = useState<Provider | null>(null);
	const [attempt, setAttempt] = useState(0);

	function toggle(provider: Provider) {
		if (demo?.name === provider.name) {
			setDemo(null);
			return;
		}
		// Pick a layout once so rotating the device keeps the session.
		const url =
			provider.mobileUrl && matchMedia("(max-width: 900px)").matches
				? provider.mobileUrl
				: provider.url;
		setDemo({ ...provider, url });
	}

	return (
		<section className="vf-demos" aria-labelledby="vf-title">
			<h1 id="vf-title">Virtual football</h1>
			<p>
				Choose a provider to open its demo. Your eat.bet play coins stay
				here.
			</p>
			<div className="vf-options">
				{providers.map((provider) => {
					const { name, detail } = provider;
					const active = name === demo?.name;
					const Icon = active ? X : Play;
					return (
						<button
							type="button"
							key={name}
							aria-label={name + " demo"}
							aria-pressed={active}
							onClick={() => toggle(provider)}
						>
							<span>
								<strong>{name}</strong>
								<small>{detail}</small>
							</span>
							<Icon aria-hidden="true" size={18} />
						</button>
					);
				})}
			</div>
			{demo && (
				<div className="provider-game">
					<div className="vf-controls">
						<span>{demo.hint}</span>
						<button
							className="oa-secondary"
							type="button"
							onClick={() => setAttempt(attempt + 1)}
						>
							<RotateCw size={15} /> Reload
						</button>
						<a
							className="oa-secondary"
							href={demo.url}
							target="_blank"
							rel="noopener noreferrer"
						>
							Open in new tab <ArrowUpRight size={16} />
						</a>
					</div>
					<GameFrame
						key={demo.name + attempt}
						name={demo.name}
						url={demo.url}
						previewOnly
					/>
				</div>
			)}
		</section>
	);
}
