import { useState } from "react";
import { ArrowUpRight, Play, RotateCw, X } from "lucide-react";
import { footballDemos } from "../../shared/game-frames.mjs";
import { GameFrame } from "../ProviderGame.jsx";
import "./virtual-football.css";

const providers = [
	{
		name: "Sportradar",
		detail: "Playradar · Football leagues and cups",
		url: footballDemos.playradar,
	},
	{
		name: "GoldenRace",
		detail: "Football · Scheduled and instant matches",
		url: footballDemos.goldenrace,
		mobileUrl: footballDemos.goldenraceMobile,
	},
];

export function VirtualFootball() {
	const [demo, setDemo] = useState<{ name: string; url: string } | null>(null);
	const [attempt, setAttempt] = useState(0);

	return (
		<section className="vf-demos" aria-labelledby="vf-title">
			<h1 id="vf-title">Virtual football</h1>
			<p>These demos run on provider sites. Your eat.bet play coins stay here.</p>
			<div className="vf-options">
				{providers.map(({ name, detail, url, mobileUrl }) => {
					const active = name === demo?.name;
					const Icon = active ? X : Play;
					return (
						<button
							type="button"
							key={name}
							aria-label={name + " demo"}
							aria-pressed={active}
							onClick={() => {
								// Pick a layout once so rotating the device keeps the session.
								const mobile = mobileUrl && matchMedia("(max-width: 900px)").matches;
								setDemo(active ? null : { name, url: mobile ? mobileUrl : url });
							}}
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
						<button className="oa-secondary" type="button" onClick={() => setAttempt(attempt + 1)}>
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
					<GameFrame key={demo.name + attempt} name={demo.name} url={demo.url} previewOnly />
				</div>
			)}
		</section>
	);
}
