import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { normalizePhone, phoneEntryError } from "../shared/phone.mjs";
import { api } from "./api.js";
import "./account.css";

const numberFormat = new Intl.NumberFormat(undefined, {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2,
});

function credits(minorUnits) {
	return numberFormat.format(minorUnits / 100);
}

function AuthForm({ view, setView, onSession, onClose, titleId }) {
	const registering = view === "register";
	const [phoneInput, setPhoneInput] = useState("");
	const showCountryCode = !phoneInput.trimStart().startsWith("+");
	const prefixId = useId();
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const sending = useRef(false);

	async function submit(event) {
		event.preventDefault();
		if (sending.current) return;
		const fields = new FormData(event.currentTarget);
		const password = fields.get("password");
		const phone = normalizePhone(fields.get("phone"));
		if (!phone) {
			setError(phoneEntryError);
			return;
		}
		if (registering && password !== fields.get("confirmation")) {
			setError("Your passwords must match.");
			return;
		}

		setError("");
		sending.current = true;
		setBusy(true);
		try {
			const result = await api(
				registering ? "/auth/register" : "/auth/login",
				{
					phone,
					password,
					...(registering && { adult: fields.has("adult") }),
				},
			);
			onSession(result.user);
			onClose();
		} catch (cause) {
			setError(cause.message);
		} finally {
			sending.current = false;
			setBusy(false);
		}
	}

	return (
		<div className="eb-auth-layout">
			<div className="eb-auth-art" aria-hidden="true" />
			<div className="eb-auth-content">
				<h2 id={titleId}>
					{registering ? "Create your account" : "Welcome to eat.bet"}
				</h2>
				<p className="eb-account-description">
					{registering
						? "Create your eat.bet account."
						: "Log in with your phone number and password."}
				</p>
				<form onSubmit={submit} className="eb-account-form">
					<label>
						Phone number
						<span className="eb-phone-field">
							{showCountryCode && (
								<span
									className="eb-phone-prefix"
									id={prefixId}
									aria-hidden="true"
								>
									+251
								</span>
							)}
							<input
								type="tel"
								name="phone"
								autoComplete="tel-national"
								aria-describedby={
									showCountryCode ? prefixId : undefined
								}
								placeholder="912 345 678"
								value={phoneInput}
								onChange={(event) =>
									setPhoneInput(event.target.value)
								}
								maxLength={32}
								required
							/>
						</span>
					</label>
					<label>
						Password
						<input
							type="password"
							name="password"
							minLength={registering ? 8 : undefined}
							maxLength={128}
							autoComplete={
								registering
									? "new-password"
									: "current-password"
							}
							placeholder={
								registering
									? "At least 8 characters"
									: "Enter your password"
							}
							required
						/>
					</label>
					{registering && (
						<>
							<label>
								Confirm password
								<input
									type="password"
									name="confirmation"
									minLength={8}
									maxLength={128}
									autoComplete="new-password"
									placeholder="Enter your password again"
									required
								/>
							</label>
							<label className="eb-account-check">
								<input name="adult" type="checkbox" required />I
								am 21 or older.
							</label>
						</>
					)}
					{error && (
						<p className="eb-account-error" role="alert">
							{error}
						</p>
					)}
					<button
						className="eb-account-primary"
						type="submit"
						disabled={busy}
					>
						{busy
							? "Please wait…"
							: registering
								? "Register"
								: "Log in"}
					</button>
				</form>
				<p className="eb-account-switch">
					{registering
						? "Already have an account? "
						: "Don’t have an account? "}
					<button
						type="button"
						disabled={busy}
						onClick={() =>
							setView(registering ? "login" : "register")
						}
					>
						{registering ? "Log in" : "Register"}
					</button>
				</p>
			</div>
		</div>
	);
}

const entryNames = {
	topup: "Test deposit",
	deposit: "Test deposit",
	withdrawal: "Test withdrawal",
	wager: "Keno result",
};

function Wallet({ user, onSession, onClose, balanceChanged, titleId }) {
	const [wallet, setWallet] = useState(null);
	const [loadError, setLoadError] = useState("");
	const [revision, setRevision] = useState(0);
	const [operation, setOperation] = useState("deposit");
	const [amount, setAmount] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const attempt = useRef(null);
	const sending = useRef(false);

	useEffect(() => {
		let active = true;
		setLoadError("");
		api("/wallet")
			.then((result) => {
				if (active) setWallet(result);
			})
			.catch((cause) => {
				if (active) setLoadError(cause.message);
			});
		return () => {
			active = false;
		};
	}, [revision]);

	async function transfer(event) {
		event.preventDefault();
		if (sending.current) return;
		const [whole, fraction = ""] = amount.split(".");
		const minorUnits = Number(whole + fraction.padEnd(2, "0"));
		setNotice("");
		setError("");
		if (
			!Number.isSafeInteger(minorUnits) ||
			minorUnits < 1 ||
			!/^\d+(\.\d{1,2})?$/.test(amount)
		) {
			setError("Enter a positive amount with up to two decimal places.");
			return;
		}
		const signature = operation + "/" + minorUnits;
		if (attempt.current?.signature !== signature) {
			attempt.current = { signature, key: crypto.randomUUID() };
		}
		sending.current = true;
		setBusy(true);
		try {
			await api(
				"/wallet/" + operation,
				{ amount: minorUnits },
				attempt.current.key,
			);
			setNotice(
				operation === "deposit"
					? credits(minorUnits) + " test credits added."
					: credits(minorUnits) + " test credits withdrawn.",
			);
			attempt.current = null;
			setAmount("");
			setWallet(null);
			setRevision((value) => value + 1);
			balanceChanged?.();
		} catch (cause) {
			setError(cause.message);
		} finally {
			sending.current = false;
			setBusy(false);
		}
	}

	async function logout() {
		if (sending.current) return;
		sending.current = true;
		setBusy(true);
		setError("");
		try {
			await api("/auth/logout", {});
			onSession(null);
			onClose();
		} catch (cause) {
			setError(cause.message);
		} finally {
			sending.current = false;
			setBusy(false);
		}
	}

	return (
		<div className="eb-wallet">
			<h2 id={titleId}>Wallet</h2>
			<p className="eb-account-description">
				Test credits have no cash value.
			</p>
			<div className="eb-wallet-balance">
				<span>Available test credits</span>
				<strong>{wallet ? credits(wallet.balance) : "—"}</strong>
			</div>
			{loadError && (
				<p className="eb-account-error" role="alert">
					{loadError}{" "}
					<button
						type="button"
						className="eb-account-link"
						onClick={() => setRevision((value) => value + 1)}
					>
						Retry
					</button>
				</p>
			)}
			{!loadError && !wallet && <p role="status">Loading wallet…</p>}
			<div
				className="eb-wallet-choices"
				role="group"
				aria-label="Transaction type"
			>
				{["deposit", "withdraw"].map((option) => (
					<button
						key={option}
						disabled={busy}
						aria-pressed={operation === option}
						onClick={() => {
							setOperation(option);
							setError("");
							setNotice("");
						}}
						type="button"
					>
						{option === "deposit" ? "Deposit" : "Withdraw"}
					</button>
				))}
			</div>
			<form className="eb-account-form" onSubmit={transfer}>
				<label>
					Amount in test credits
					<input
						name="amount"
						inputMode="decimal"
						type="number"
						min="0.01"
						step="0.01"
						placeholder="0.00"
						value={amount}
						disabled={busy}
						onChange={(event) => setAmount(event.target.value)}
						required
					/>
				</label>
				<button
					className="eb-account-primary"
					disabled={busy || !wallet}
					type="submit"
				>
					{busy
						? "Please wait…"
						: operation === "deposit"
							? "Add test credits"
							: "Withdraw test credits"}
				</button>
			</form>
			{error && (
				<p className="eb-account-error" role="alert">
					{error}
				</p>
			)}
			{notice && (
				<p className="eb-account-success" role="status">
					{notice}
				</p>
			)}
			<section className="eb-history" aria-label="Transaction history">
				<h3>Transaction history</h3>
				{wallet &&
					(wallet.entries.length ? (
						<ul>
							{wallet.entries.map((entry) => (
								<li key={entry.id}>
									<div>
										<b>
											{entryNames[entry.type] ||
												entry.type.replaceAll("_", " ")}
										</b>
										<small>
											{new Date(
												entry.createdAt,
											).toLocaleString()}
										</small>
									</div>
									<div>
										<b
											className={
												entry.amount > 0
													? "eb-credit"
													: undefined
											}
										>
											{entry.amount > 0 ? "+" : ""}
											{credits(entry.amount)}
										</b>
										<small>
											Balance {credits(entry.balance)}
										</small>
									</div>
								</li>
							))}
						</ul>
					) : (
						<p>No transactions yet.</p>
					))}
			</section>
			<div className="eb-wallet-footer">
				<span>{user?.phone}</span>
				<button
					type="button"
					onClick={logout}
					disabled={busy}
					className="eb-account-link"
				>
					Log out
				</button>
			</div>
		</div>
	);
}

function AccountDialog({ view, titleId, onClose, children }) {
	const dialogRef = useRef(null);
	useEffect(() => {
		const dialog = dialogRef.current;
		const trigger = document.activeElement;
		dialog.showModal();
		const originalOverflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		return () => {
			dialog.close();
			document.body.style.overflow = originalOverflow;
			if (trigger instanceof HTMLElement && trigger.isConnected)
				trigger.focus({ preventScroll: true });
		};
	}, []);

	return createPortal(
		<dialog
			ref={dialogRef}
			className={
				"eb-account-dialog" +
				(view === "wallet" ? " eb-wallet-dialog" : "")
			}
			aria-labelledby={titleId}
			onCancel={(event) => {
				event.preventDefault();
				onClose();
			}}
			onClick={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			<div className="eb-account-shell">
				<button
					type="button"
					className="eb-account-close"
					aria-label="Close"
					onClick={onClose}
				>
					<X size={18} aria-hidden="true" />
				</button>
				{children}
			</div>
		</dialog>,
		document.body,
	);
}

export function AuthDialog({ view, setView, onSession, onClose }) {
	const titleId = useId();
	return (
		<AccountDialog {...{ view, titleId, onClose }}>
			<AuthForm
				key={view}
				{...{ view, setView, onSession, onClose, titleId }}
			/>
		</AccountDialog>
	);
}

export function Account({
	view,
	setView,
	user,
	onSession,
	onClose,
	balanceChanged,
}) {
	const titleId = useId();
	if (view !== "wallet")
		return <AuthDialog {...{ view, setView, onSession, onClose }} />;
	return (
		<AccountDialog {...{ view, titleId, onClose }}>
			<Wallet
				{...{ user, onSession, onClose, balanceChanged, titleId }}
			/>
		</AccountDialog>
	);
}

export default Account;
