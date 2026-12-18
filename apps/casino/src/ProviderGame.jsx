import { ArrowLeft, ArrowUpRight, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getDemoPlayers } from "./provider-offers.js";
import "./provider-game.css";

export function GameFrame({ name, url, previewOnly = false }) {
	const [status, setStatus] = useState("loading");
	useEffect(() => {
		const blocked = (event) => {
			if (event.effectiveDirective === "frame-src") setStatus("blocked");
		};
		document.addEventListener("securitypolicyviolation", blocked);
		return () =>
			document.removeEventListener("securitypolicyviolation", blocked);
	}, []);
	return (
		<div className="player-screen">
			{status !== "blocked" && (
				<iframe
					title={name + " demo"}
					src={url}
					sandbox={
						previewOnly
							? "allow-scripts allow-same-origin"
							: "allow-scripts allow-same-origin allow-forms allow-pointer-lock"
					}
					referrerPolicy={
						previewOnly
							? "no-referrer"
							: "strict-origin-when-cross-origin"
					}
					allow="autoplay; fullscreen"
					allowFullScreen
					onLoad={() =>
						setStatus((current) =>
							current === "blocked" ? current : "loaded",
						)
					}
				/>
			)}
			{status !== "loaded" && (
				<span className="player-status" role="status">
					{status === "blocked"
						? "This game player is unavailable."
						: `Loading ${name}…`}
				</span>
			)}
		</div>
	);
}

export default function ProviderGame({ game, onClose }) {
	const { primary, alternate } = getDemoPlayers(game);
	const [player, setPlayer] = useState(primary);
	const [attempt, setAttempt] = useState(0);
	// Choose the layout once. Rotating the device must not restart a demo.
	const [mobile] = useState(() => matchMedia("(max-width: 900px)").matches);
	const back = useRef(null);

	useEffect(() => {
		back.current.focus();
		back.current.scrollIntoView({ block: "nearest" });
	}, []);

	const otherPlayer = player === primary ? alternate : primary;
	const url = mobile && player.mobileUrl ? player.mobileUrl : player.url;
	return (
		<section
			className="provider-game"
			aria-labelledby="provider-game-title"
			onKeyDown={(event) => {
				if (event.key === "Escape") onClose();
			}}
		>
			<button
				type="button"
				ref={back}
				className="player-back"
				onClick={onClose}
			>
				<ArrowLeft size={17} /> Back to games
			</button>
			<header className="player-heading">
				<h1 id="provider-game-title">{game.name}</h1>
				<p>
					{player.studio} · Studio demo ·{" "}
					{player.previewOnly
						? "Your eat.bet play coins stay here."
						: "Uses the studio’s practice balance"}
				</p>
				{player.hint && <p>{player.hint}</p>}
			</header>
			<GameFrame
				key={`${url}:${attempt}`}
				name={game.name}
				url={url}
				previewOnly={player.previewOnly}
			/>
			<div className="player-controls">
				<button
					type="button"
					onClick={() => setAttempt((value) => value + 1)}
				>
					<RotateCw size={15} /> Reload game
				</button>
				{player.previewOnly && (
					<a href={url} target="_blank" rel="noopener noreferrer">
						Open in new tab <ArrowUpRight size={16} />
					</a>
				)}
				{otherPlayer && (
					<button
						type="button"
						onClick={() => setPlayer(otherPlayer)}
					>
						Try {otherPlayer.service} player
					</button>
				)}
			</div>
		</section>
	);
}
