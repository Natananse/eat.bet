import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Play, X } from "lucide-react";
import "./provider-game.css";

import { getProviderOffers } from "./provider-offers.js";

export default function ProviderGame({ game, onClose, onLocalPlay }) {
	const dialogRef = useRef(null);
	const titleId = useId();
	const { offer, embed: primary, alternate } = getProviderOffers(game);
	const [useAlternate, setUseAlternate] = useState(false);
	const embed = useAlternate ? alternate : primary;
	const [showDemo, setShowDemo] = useState(false);
	const source = game.sourceUrl || game.detailsUrl;
	useEffect(() => {
		const dialog = dialogRef.current;
		const trigger = document.activeElement;
		dialog.showModal();
		const overflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		return () => {
			dialog.close();
			document.body.style.overflow = overflow;
			if (trigger instanceof HTMLElement && trigger.isConnected)
				trigger.focus({ preventScroll: true });
		};
	}, []);
	return createPortal(
		<dialog
			className={
				"provider-game" + (showDemo ? " provider-game-wide" : "")
			}
			ref={dialogRef}
			aria-labelledby={titleId}
			onCancel={(event) => {
				event.preventDefault();
				onClose();
			}}
			onClick={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<section>
				<button
					type="button"
					className="provider-close"
					aria-label="Close"
					onClick={onClose}
				>
					<X size={20} />
				</button>
				<div className="provider-game-title">
					{game.image && <img src={game.image} alt="" />}
					<div>
						<span>
							{embed?.studio || offer?.studio || game.provider}
						</span>
						<h2 id={titleId}>{game.name}</h2>
					</div>
				</div>
				{embed ? (
					<>
						<p>
							{embed.service} supplies this free demo with its own
							play balance.
							{embed.service === "SlotRanker" &&
								" The player asks you to confirm your age."}
						</p>
						{showDemo ? (
							<div className="provider-player">
								<iframe
									title={game.name + " demo"}
									src={embed.url}
									referrerPolicy="strict-origin-when-cross-origin"
									sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock"
									allow="autoplay; fullscreen"
									allowFullScreen
								/>
								<a
									className="provider-source"
									href={embed.url}
									target="_blank"
									rel="noopener noreferrer"
								>
									Open demo in a new tab{" "}
									<ExternalLink size={16} />
								</a>
								{alternate && (
									<button
										className="provider-source provider-switch"
										type="button"
										onClick={() =>
											setUseAlternate(!useAlternate)
										}
									>
										Try{" "}
										{useAlternate
											? primary.service
											: alternate.service}
									</button>
								)}
							</div>
						) : (
							<button
								type="button"
								className="provider-action"
								onClick={() => setShowDemo(true)}
							>
								<Play size={16} /> Play free demo
							</button>
						)}
					</>
				) : (
					<p>
						{offer
							? offer.instructions ||
								(offer.kind === "demo"
									? "The studio offers a demo in a separate tab."
									: "Visit the studio’s game page for its demo options.")
							: "Open the original PlayCassa listing to see its launch options."}
					</p>
				)}
				{offer && (
					<a
						className={
							embed ? "provider-source" : "provider-action"
						}
						href={offer.url}
						target="_blank"
						rel="noopener noreferrer"
					>
						{offer.label ||
							(offer.kind === "demo"
								? "Open studio demo"
								: "Visit " + offer.studio)}{" "}
						<ExternalLink size={16} />
					</a>
				)}
				{source && (
					<a
						className={
							offer || embed
								? "provider-source"
								: "provider-action"
						}
						href={source}
						target="_blank"
						rel="noopener noreferrer"
					>
						{game.sourceRequiresAccount
							? "Open PlayCassa · sign-in required"
							: "View on PlayCassa"}{" "}
						<ExternalLink size={16} />
					</a>
				)}
				{onLocalPlay && (
					<button
						type="button"
						className="provider-source provider-switch"
						onClick={onLocalPlay}
					>
						Play eat.bet Keno
					</button>
				)}
				{!source && !offer && !embed && (
					<span className="provider-unavailable">
						External launch unavailable
					</span>
				)}
			</section>
		</dialog>,
		document.body,
	);
}
