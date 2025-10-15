import { App, FileSystemAdapter, removeIcon, setIcon, WorkspaceLeaf } from "obsidian"
import P4Plugin from "./main"
import { MutationTracker } from "./MutationTracker"


export const Icons = Object.freeze({
	UNADDED: "file-plus-2",
	OPEN_BY_SELF: "pencil",
	OPEN_BY_OTHER: "user-round-pen",
	UNOPENED: "lock",
	MARK_FOR_ADD: "plus",
	CHECK_OUT: "check",
	SUBMIT: "send"
});

export class FileIconManager {
	private readonly plugin: P4Plugin
	private readonly app: App
	private readonly mutationManager = new MutationTracker();

	constructor(plugin: P4Plugin) {
		this.plugin = plugin
		this.app = this.plugin.app;

		plugin.registerEvent(this.app.workspace.on('layout-change', () => this.refreshAllIcons()));
		this.plugin.cache.onCacheUpdate(() => this.refreshAllIcons());
	}

	public async refreshAllIcons(): Promise<void> {
		await Promise.all(this.app.workspace.getLeavesOfType("file-explorer").map(leaf => this.manageLeaf(leaf)))
	}

	public async refreshIcons(containerEl: HTMLElement) {
		console.log("Refreshing Icons");

		const elements = containerEl.findAll('.nav-file > .tree-item-self');

		if (!elements) {
			return;
		}

		await Promise.all(
			elements.map(async (element) => {
				const vaultPath = element.getAttribute("data-path");

				if (!vaultPath) {
					return;
				}

				this.plugin.cache.getFileState(vaultPath).then(state => {
					element.addClass("p4-file");
					element.toggleClass("p4-checked-out", !!state.openedFor)
					element.toggleClass("p4-self-checked-out", state.openedFor?.user === this.plugin.settings.digipenUsername)
					element.toggleClass("p4-unadded", !!state.isUnadded);

					let div: HTMLElement = element.find(".p4-icon");

					if (!div) {
						div = element.createEl("div", { cls: "p4-icon" });
					}

					if (state.isUnadded) {
						setIcon(div, Icons.UNADDED);
						return;
					}

					if (!state.openedFor) {
						setIcon(div, Icons.UNOPENED);
						return;
					}

					if (state.openedFor.user === this.plugin.settings.digipenUsername) {
						setIcon(div, Icons.OPEN_BY_SELF)
					} else {
						setIcon(div, Icons.OPEN_BY_OTHER)
					}
				})
				// const state = await this.plugin.cache.getFileState(vaultPath);
			})
		)
	}


	private async manageLeaf(leaf: WorkspaceLeaf) {
		const containerEl = leaf.view.containerEl.find('.nav-files-container > div');

		this.refreshIcons(containerEl);

		this.mutationManager.stopObserver(containerEl);

		this.mutationManager.setObserver(
			containerEl,
			{
				subtree: true,
				childList: true,
				attributeFilter: ['data-path'],
			},
			(mutations) => {
				for (const mutation of mutations) {
					if (mutation.attributeName === 'data-path') {
						this.refreshIcons(containerEl);
						return;
					}

					for (const addedNode of mutation.addedNodes) {
						if (addedNode instanceof HTMLElement && addedNode.hasClass('tree-item')) {
							this.refreshIcons(containerEl);
							return;
						}
					}
				}
			}
		);
	}

	public unload() {
		this.mutationManager.stopAllObservers();
	}


}
