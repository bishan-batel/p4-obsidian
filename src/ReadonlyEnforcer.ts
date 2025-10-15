import { App, FileSystemAdapter, MarkdownView, removeIcon, setIcon, WorkspaceLeaf } from "obsidian"
import P4Plugin from "./main"
import { MutationTracker } from "./MutationTracker"
// import * as fs from "fs/promises"
import * as fsSync from "fs"
import { Icons } from "./FileIconManager";


const TOGGLE_PREVIEW_COMMAND_ID = "markdown:toggle-preview";

export class ReadonlyEnforcer {

	private readonly plugin: P4Plugin
	private readonly app: App
	private readonly mutationManager = new MutationTracker();
	private originalTogglePreviewCommand: (checking: boolean) => boolean

	constructor(plugin: P4Plugin) {
		this.plugin = plugin
		this.app = this.plugin.app;

		plugin.registerEvent(this.app.workspace.on('layout-change', () => {
			this.refreshAllMarkdownViews();
		}));

		this.plugin.cache.onCacheUpdate(() => this.refreshAllMarkdownViews());

		const previewCommand = (this.app as any).commands.commands[TOGGLE_PREVIEW_COMMAND_ID];

		this.originalTogglePreviewCommand = previewCommand.checkCallback;

		const ogFunc: (checking: boolean) => boolean = previewCommand.checkCallback;

		previewCommand.checkCallback = function(checking: boolean): boolean {
			const fileAdapter = plugin.app.vault.adapter as FileSystemAdapter;
			const localPath = plugin.app.workspace.activeEditor?.file?.path;

			if (!localPath) {
				console.log("Intercepted: no path");
				return ogFunc.apply(this, [checking]);
			}

			const path = fileAdapter.getFullPath(localPath);

			try {
				fsSync.accessSync(path, fsSync.constants.W_OK);
			} catch (err) {
				console.log("Intercepted: Ignoring input, not sync");
				return false;
			}

			return ogFunc.apply(this, [checking]);
		}
	}

	private async refreshAllMarkdownViews(): Promise<void> {
		await Promise.all(this.app.workspace.getLeavesOfType("markdown").map(leaf => this.updateAccess(leaf.view as MarkdownView)))
	}

	private async manageLeaf(view: MarkdownView) {
		this.mutationManager.stopObserver(view.containerEl);

		await this.updateAccess(view);

		this.mutationManager.setObserver(
			view.containerEl,
			{
				attributes: true,
			},
			(mutations) => {
				for (const mutation of mutations) {
					if (mutation.attributeName === 'data-set') {
						this.updateAccess(view);
						return;
					}
				}
			}
		);
	}

	private async updateAccess(view: MarkdownView) {
		if (!view.file?.path) {
			return;
		}

		const fileAdapter = this.app.vault.adapter as FileSystemAdapter;
		const mode = view.containerEl.dataset.mode;

		const path = fileAdapter.getFullPath(view.file.path);

		const editButtonEl = view.containerEl.find(".view-header > .view-actions button.view-action>svg.lucide-edit-3")?.parentElement as HTMLButtonElement;
		const headerTitleEl = view.containerEl.find("div .view-header-title") as HTMLDivElement;
		const inlineTitleEl = view.containerEl.find(".mod-header>div.inline-title") as HTMLDivElement;


		const viewActions = editButtonEl?.parentElement as HTMLDivElement;

		if (viewActions && this.plugin.settings.experimental) {
			this.plugin.cache.getFileState(view.file.path).then(state => {
				const path = view.file?.path;
				if (!path) return;

				view.containerEl.findAll(".p4-view-action").forEach(el => el.remove())

				const viewAction = viewActions.createEl("button", { cls: ["p4-view-action", "view-action", "clickable-icon"] });

				const checkOut = () => {
					setIcon(viewAction, Icons.CHECK_OUT);
					viewAction.addClass("p4-check-out");
					viewActions.title = "[P4] Check out this file";
					viewAction.onclick = () => {
						viewAction.disabled = true;
						this.plugin.client.checkOut(path).finally(() => viewAction.disabled = false);
					}
				}

				const submit = () => {
					setIcon(viewAction, Icons.SUBMIT);
					viewAction.addClass("p4-submit");
					viewActions.title = "[P4] Submit this file";
					viewAction.onclick = () => {
						viewAction.disabled = true;
						this.plugin.client.submit(path).finally(() => viewAction.disabled = false);
					}
				}

				const add = () => {
					setIcon(viewAction, Icons.MARK_FOR_ADD);
					viewAction.addClass("p4-add");
					viewActions.title = "[P4] Add this file (will also submit it)";
					viewAction.onclick = () => {
						viewAction.disabled = true;
						this.plugin.client.submit(path).finally(() => viewAction.disabled = false);;
					}
				}

				if (state.isUnadded) {
					add();
					return;
				}

				if (!state.openedFor) {
					checkOut();
					return;
				}

				if (state.openedFor.user === this.plugin.settings.digipenUsername) {
					submit();
					return;
				} else {
					setIcon(viewActions, Icons.OPEN_BY_OTHER)
					viewAction.addClass("p4-opened-by-other");
					viewActions.title = `This file is checked out by ${state.openedFor.user}`;
					viewAction.disabled = true;
					return;
				}
			});
		}

		try {
			fsSync.accessSync(path, fsSync.constants.W_OK);

			view.containerEl.removeClass("p4-readonly");
			headerTitleEl?.setAttribute("contenteditable", "true");
			inlineTitleEl?.setAttribute("contenteditable", "true");
			if (editButtonEl) editButtonEl.disabled = false;

			return;
		} catch (err) {
			const oldSaveFunc = view.save;
			const oldSave = (clear?: boolean) => oldSaveFunc.apply(view, clear);

			if (!(view.save as any).isSaveOverride) {
				function p4saveoverride(clear?: boolean) {
					let path = view.file?.path ?? null;

					if (path == null) return oldSave(clear);

					path = fileAdapter.getFullPath(path);

					try {
						fsSync.accessSync(path!!, fsSync.constants.W_OK);
						return oldSave(clear);
					} catch (err) { }
				}
				p4saveoverride.isSaveOverride = true;
				(view as any).save = p4saveoverride;
			}
		}

		view.containerEl.addClass("p4-readonly");

		// make titles not editable
		headerTitleEl?.setAttribute("contenteditable", "false");
		inlineTitleEl?.setAttribute("contenteditable", "false");
		if (editButtonEl) editButtonEl.disabled = true;

		if (mode == "source") {
			view.setState({ mode: "preview" }, { history: false });
		}
	}

	unload() {
		this.mutationManager.stopAllObservers();

		const previewCommand = (this.app as any).commands.commands[TOGGLE_PREVIEW_COMMAND_ID];

		if (previewCommand) {
			previewCommand.checkCallback = this.originalTogglePreviewCommand
		}
	}

}
