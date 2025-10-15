import { App, EditableFileView, Editor, FileSystemAdapter, MarkdownPreviewView, MarkdownView, Modal, Notice, Plugin, PluginSettingTab, ProgressBarComponent, Setting, TextFileView, TFolder } from 'obsidian';

import * as fs from "fs"
import { p4CacheUpdateEvent, PerforceCache } from './PerforceCache';
import { FileIconManager, Icons } from './FileIconManager';
import { P4Client } from './P4Client';
import { ReadonlyEnforcer } from './ReadonlyEnforcer';

// Remember to rename these classes and interfaces!

export const P4_PORT = "ssl:perforce3.digipen.edu:1666";

interface P4Settings {
	port: string,
	digipenUsername: string
	clientName: string,
	p4Command: string,
	experimental: boolean
}

const DEFAULT_SETTINGS: Partial<P4Settings> = {
	port: P4_PORT,
	p4Command: "p4",
	experimental: false
}

export default class P4Plugin extends Plugin {
	settings: P4Settings;

	cache: PerforceCache;
	fileIconManager: FileIconManager;
	enforcer: ReadonlyEnforcer;
	client: P4Client;
	statusEl: HTMLElement;

	async onload() {
		await this.loadSettings();

		// This adds a settings tab so the user can configure various aspects of the plugin
		this.addSettingTab(new P4SettingsTab(this.app, this));

		// create cache
		this.cache = new PerforceCache(this);
		this.client = new P4Client(this);
		this.enforcer = new ReadonlyEnforcer(this);

		if (this.settings.experimental) {
			await this.onloadExperimental();
		}

		this.updateOnScreenMessage()
	}

	async onloadExperimental() {
		console.log("Experimental Loading");

		if (!this.settings.digipenUsername) {
			new Notice("Go into Settings > Perforce Integration and put your digipen username! (restart Obsidian after!)", 0);
			return;
		}

		if (!this.settings.clientName) {

			const adapter = this.app.vault.adapter as FileSystemAdapter;

			const basePath = adapter.getBasePath();

			const clients = await this.client.p4Command(["clients", "--me"]);

			this.settings.clientName = clients.find(
				(client: any) => {
					console.log(client["Root"]);
					return basePath.startsWith(client["Root"]);
				}
			)?.client;
		}

		if (!this.settings.clientName) {

			new Notice("Failed to determine perforce client name!", 0);
			return;
		}


		{
			this.statusEl = this.addStatusBarItem();
			this.statusEl.createEl('span', { text: `[p4] Logged in as ${this.settings.digipenUsername}`, cls: 'p4-username' });
			this.statusEl.addClass("p4-status-bar")
			this.statusEl.createEl('span', { cls: 'p4-checked-out-by' });
		}

		this.registerEvent(this.app.workspace.on('active-leaf-change', async (leaf) => {
			const statusText = this.statusEl.find("span.p4-checked-out-by");

			statusText.innerText = "";

			if (!(leaf?.view instanceof MarkdownView)) return;

			const view = leaf.view as MarkdownView;

			const path = view.file?.path ?? null;

			if (!path) {
				return;
			}


			const state = await this.cache.getFileState(path);

			if (state.isUnadded) {
				statusText.textContent = `This file has not been added to the depot`;
				return;
			}

			if (!state.openedFor) {
				return;
			}

			if (state.openedFor?.user == this.settings.digipenUsername) {
				statusText.textContent = `This file is checked out by you!`;
				return;
			} else {
				statusText.textContent = `This file is checked out by ${state.openedFor.user}`;
				return;
			}
		}))

		this.addCommand({
			id: "p4-refresh",
			name: "Refresh Perforce Database (sync) [P4]",
			callback: () => { this.cache.rebuildDatabase() }
		})

		this.addCommand({
			id: "p4-check-out",
			name: "Check out current file [P4]",
			callback: async () => {
				const path = this.app.workspace.activeEditor?.file?.path;

				if (!path) {
					new Notice("Cannot check out with no file open!", 3000);
					return;
				}

				await this.client.checkOut(path);
			}
		})

		this.addCommand({
			id: "p4-submit",
			name: "Submit current file [P4]",
			callback: async () => {
				const path = this.app.workspace.activeEditor?.file?.path;

				if (!path) {
					new Notice("Cannot check out with no file open!", 3000);
					return;
				}

				await this.client.submit(path);
			}
		})

		this.addRibbonIcon("refresh-ccw", "Refresh perforce", async () => await this.cache.rebuildDatabase());

		this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
			if (file instanceof TFolder) {
				return;
			}

			menu.addItem(async item => {
				const state = await this.cache.getFileState(file.path);

				if (state.isUnadded) {
					item.setTitle("P4: Add file")
						.setIcon(Icons.MARK_FOR_ADD)
						.onClick(async () => {
							await this.client.submit(file.path);
						});
				} else if (!state.openedFor) {
					item.setTitle("P4: Check Out")
						.setIcon(Icons.CHECK_OUT)
						.onClick(async () => {
							await this.client.checkOut(file.path);
						});
				} else {
					item.setTitle("P4: Submit" + (state.isUnadded ? " and Add" : ""))
						.setIcon(Icons.SUBMIT)
						.setDisabled(state.openedFor != undefined && state.openedFor?.user != this.settings.digipenUsername && !state.isUnadded)
						.onClick(async () => {
							await this.client.submit(file.path);
						});
				}

			})
		}));

		this.fileIconManager = new FileIconManager(this);
		await this.cache.rebuildDatabase();

	}

	onunload() {
		this.cache?.unload();
		this.fileIconManager?.unload();
		this.enforcer?.unload();
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.updateOnScreenMessage();
	}

	private updateOnScreenMessage() {
		document.body.find(".p4-activate-windows")?.remove();

		if (this.settings.digipenUsername == "kyle.esguerra") {
			new Notice("fuck you asshole you ruined my life", 5000);

			const span = document.body.createSpan("p4-activate-windows");
			span.innerText = "Activate Windows";

			span.createSpan("p4-go-to-settings").innerText = "Go to Settings to activate Windows";

			span.onclick = () => {
				new Notice("fuck you asshole you ruined my life", 2000);
			};
		}


		if (this.settings.experimental && !this.settings.digipenUsername) {
			const span = document.body.createSpan("p4-activate-windows");
			span.innerText = "Activate Perforce";

			span.createSpan("p4-go-to-settings").innerText = "Go to Settings to activate Perforce";
			span.onclick = () => {
				new Notice("Go into Settings > Perforce Integration and put your digipen username! (restart Obsidian after!)", 5000);
			};
		}
	}
}

class P4SettingsTab extends PluginSettingTab {
	plugin: P4Plugin;

	constructor(app: App, plugin: P4Plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;

		new Setting(containerEl)
			.setName('Experimental Perforce Integration (requires restart)')
			.addToggle(toggle => toggle
				.setValue(this.plugin.settings.experimental)
				.onChange(async experimental => {
					this.plugin.settings.experimental = experimental;
					await this.plugin.saveSettings();
				})
			)


		containerEl.empty();

		new Setting(containerEl)
			.setName("Experimental Mode")
			.addToggle(text => text
				.setValue(this.plugin.settings.experimental)
				.onChange(async toggle => {
					this.plugin.settings.experimental = toggle;
					await this.plugin.saveSettings();
					new Notice("Restart obsidian to see changes!", 0);
				})
			)

		// new Setting(containerEl)
		// 	.setName('Perforce Port')
		// 	.addText(text => text
		// 		.setPlaceholder(P4_PORT)
		// 		.setDisabled(true)
		// 		.setValue(this.plugin.settings.port)
		// 		.onChange(async port => {
		// 			this.plugin.settings.port = port;
		// 			await this.plugin.saveSettings();
		// 		})
		// 	)

		new Setting(containerEl)
			.setName('Digipen Username (IMPORTANT)')
			.setDesc('user.name@digipen.edu but without the "@digipen.edu"')
			.addText(text => text
				.setPlaceholder("user.name")
				.setValue(this.plugin.settings.digipenUsername)
				.onChange(async username => {
					this.plugin.settings.digipenUsername = username;
					await this.plugin.saveSettings();
				})
			)

		new Setting(containerEl)
			.setName('P4 Command (only edit if you know what you are doing)')
			.addText(text => text
				.setPlaceholder("p4")
				.setValue(this.plugin.settings.p4Command)
				.onChange(async text => {
					this.plugin.settings.p4Command = text;
					await this.plugin.saveSettings();
				})
			)

		new Setting(containerEl)
			.setName("Client Name (don't edit unless you know what you are doing)")
			.addText(text => text
				.setValue(this.plugin.settings.clientName)
				.onChange(async text => {
					this.plugin.settings.clientName = text;
					await this.plugin.saveSettings();
				})
			)

	}
}
