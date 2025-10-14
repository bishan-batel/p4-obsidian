import { App, FileSystemAdapter, FileView, MarkdownFileInfo, Notice, ProgressBarComponent, TFile } from "obsidian";
import P4Plugin from "./main";
import * as schemas from "./p4Schemas";

export interface P4FileState {
	openedFor?: schemas.Open,
	state?: schemas.FileState,
	isUnadded?: boolean
}

export const p4CacheUpdateEvent = new CustomEvent("p4-cache-update");

export class PerforceCache {
	public readonly p4: P4Plugin

	/**
	* Local cache from vault local filepath to checkout status
	*/
	private internalCache: Map<string, P4FileState>

	constructor(p4: P4Plugin) {
		this.p4 = p4;
		this.internalCache = new Map<string, P4FileState>();
	}


	onCacheUpdate(callback: () => void) {
		document.addEventListener(p4CacheUpdateEvent.type, callback);
	}


	progressBarEl: HTMLElement;
	progressBar: ProgressBarComponent;

	/**
	* Refreshes this cache
	*/
	async rebuildDatabase() {
		console.log("Rebuilding P4 Database");

		this.internalCache.clear();


		if (!this.progressBarEl) {
			this.progressBarEl = this.p4.statusEl.createEl('span', { cls: "p4-progress-container" });
			this.progressBar = new ProgressBarComponent(this.progressBarEl);
		}

		this.progressBarEl.show();
		this.progressBar.setDisabled(false);

		try {
			this.progressBar.setValue(100 * 0);
			// sync
			await this.p4.client.p4Command(["sync"]);

			this.progressBar.setValue(100 * 1 / 3);

			const adapter = this.p4.app.vault.adapter as FileSystemAdapter;

			// OS vault path
			const vaultPath = adapter.getBasePath();

			// P4 Formatted depot relative path
			const vaultDepotPath = (await this.p4.client.p4Command(["where", vaultPath]) as schemas.Where[]).first()?.depotFile?.replace("...", "");

			if (!vaultDepotPath) {
				new Notification("Failed to get vault as perforce depot path, check if this vault is inside a depot");
				throw new Error("Failed to get vault depot path");
			}

			this.progressBar.setValue(100 * 2 / 3);


			const allFiles: schemas.FileState[] = await this.p4.client.p4Command(["files", `${vaultPath}/...`]);


			let processed = 0;

			allFiles.forEach((file) => {
				if (!file.depotFile.startsWith(vaultDepotPath)) {
					console.error("Unknown state case for: ", file.depotFile);
					return;
				}

				let localPath = file.depotFile.substring(vaultDepotPath.length);

				if (localPath.startsWith('/')) {
					localPath = localPath.substring(1);
				}

				if (localPath.startsWith(".obsidian")) {
					return;
				}

				this.internalCache.set(localPath, { state: file });
				this.progressBar.setValue(100 * (++processed / allFiles.length));
			});

			const openedFiles: schemas.Open[] = await this.p4.client.p4Command(["opened", "-a", `${vaultPath}/...`]);

			processed = 0;

			openedFiles.forEach((file) => {
				if (!file.depotFile.startsWith(vaultDepotPath)) {
					console.error("Unknown state case for: ", file.clientFile);
					return;
				}

				let localPath = file.depotFile.substring(vaultDepotPath.length);

				if (localPath.startsWith('/')) {
					localPath = localPath.substring(1);
				}

				if (localPath.startsWith(".obsidian")) {
					return;
				}

				this.internalCache.set(localPath, { openedFor: file });
				this.progressBar.setValue(100 * (++processed / openedFiles.length));
			});


			const allVaultFiles = this.p4.app.vault.getFiles();


			processed = 0;
			await Promise.all(allVaultFiles.map(async (file) => {
				if (!this.internalCache.has(file.path)) {
					await this.forceUpdateCacheForFile(file.path);
				}
				this.progressBar.setValue(100 * (++processed / allVaultFiles.length));
			}));

			document.dispatchEvent(p4CacheUpdateEvent);

		} catch (err) {
			console.error(err);
			new Notice(`Error occured while rebuilding perforce database!\n${err}`);
		}

		this.progressBar.setValue(100);
		this.progressBar.setDisabled(true);
		this.progressBarEl.hide();
	}


	public async forceUpdateCacheForFile(path: string, emitCacheUpdate: boolean = false): Promise<P4FileState> {
		const adapter = this.p4.app.vault.adapter as FileSystemAdapter;
		const absolutePath = adapter.getFullPath(path);

		console.log("Updating cache for " + path);

		let output = await this.p4.client.p4Command(["files", absolutePath]);

		if (output.first()?.severity) {
			this.internalCache.set(path, { isUnadded: true })
		} else {
			output = await this.p4.client.p4Command(["opened", "-a", absolutePath]);

			let info: schemas.Open | undefined = output?.first();

			const state: P4FileState = { openedFor: info, state: info };

			this.internalCache.set(path, state);
		}

		if (emitCacheUpdate) {
			document.dispatchEvent(p4CacheUpdateEvent);
		}

		return this.internalCache.get(path)!!;
	}

	public async getFileState(path: string, emitCacheUpdate: boolean = false): Promise<P4FileState> {
		return this.internalCache.get(path) ?? await this.forceUpdateCacheForFile(path, emitCacheUpdate);
	}

	public getFileStateSync(path: string, emitCacheUpdate: boolean = false): P4FileState {
		return this.internalCache.get(path) ?? {};
	}

	public unload() {
		this.internalCache.clear();
	}
}
