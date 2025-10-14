import { App, FileSystemAdapter, WorkspaceLeaf } from "obsidian"
import P4Plugin from "./main"

export class MutationTracker {
	private readonly mutationObservers = new Map<HTMLElement, MutationObserver>();

	public setObserver(element: HTMLElement | null, options: MutationObserverInit, callback: MutationCallback): void {
		if (!element) return;
		const observer = new MutationObserver(callback);

		if (this.mutationObservers.has(element)) {
			this.mutationObservers.get(element)?.disconnect();
		}

		observer.observe(element, options);

		this.mutationObservers.set(element, observer);
	}

	public stopObserver(element: HTMLElement) {
		this.mutationObservers.get(element)?.disconnect();
		this.mutationObservers.delete(element);
	}

	public stopAllObservers() {
		this.mutationObservers.forEach((observer) => observer.disconnect());
		this.mutationObservers.clear();
	}
}
