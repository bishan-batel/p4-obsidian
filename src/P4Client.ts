import { App, FileSystemAdapter, Notice } from "obsidian";
import P4Plugin, { P4_PORT } from "./main";
import { PerforceCache } from "./PerforceCache";
import * as process from 'process'
import * as childProcess from "child_process"

export class P4Client {
	plugin: P4Plugin
	cache: PerforceCache
	app: App


	constructor(plugin: P4Plugin) {
		this.plugin = plugin;
		this.app = this.plugin.app;
		this.cache = plugin.cache;
	}

	async checkOut(localPath: string) {
		const adapter = this.app.vault.adapter as FileSystemAdapter;
		const path = adapter.getFullPath(localPath);

		if ((await this.p4Command(["files", path])).first()?.severity != undefined) {
			const output = await this.p4Command(["add", path]);

			if (output.first()?.severity) {
				new Notice(`Failed to add ${localPath.split("/").last()} to check out!`, 0);
				return;
			}
		}

		const output = await this.p4Command(["edit", path]);

		if (output.first()?.severity) {
			console.error("Failed to check out file", output);
			new Notice(`Failed to check out file : ${localPath}, ${output.toString()}`, 0);
			return;
		}

		await this.cache.forceUpdateCacheForFile(localPath, true);
	}

	async submit(localPath: string) {
		const adapter = this.app.vault.adapter as FileSystemAdapter;
		const path = adapter.getFullPath(localPath);

		if ((await this.p4Command(["files", path])).first()?.severity != undefined) {
			const output = await this.p4Command(["add", path]);

			if (output.first()?.severity) {
				new Notice(`Failed to add ${localPath.split("/").last()} to submit!`, 0);
				return;
			}
		}

		const output = await this.p4Command(["submit", "-d", `Updated ${localPath.split("/").last()}`, path]);

		if (output.first()?.severity) {

			if (output.first().data?.trim() == "No files to submit from the default changelist.") {
				return;
			}

			console.error("Failed to submit file", output);
			new Notice(`Failed to submit file : ${localPath}, ${output.toString()}`, 0);
			return;
		}

		await this.cache.forceUpdateCacheForFile(localPath, true);
	}

	async p4Command(args: string[]): Promise<any[]> {
		return new Promise((resolve, reject) => {
			if (this.plugin.settings.digipenUsername == "") {
				reject("Perforce lgoin details not set in settings")
				return;
			}

			const env = {
				"P4CLIENT": this.plugin.settings.clientName,
				"P4USER": this.plugin.settings.digipenUsername,
				"P4PORT": this.plugin.settings.port,
				...process.env,
			};

			if (this.plugin.settings.digipenUsername) {
				args = ["-u", this.plugin.settings.digipenUsername, ...args];
			}

			if (this.plugin.settings.clientName) {
				args = ["-c", this.plugin.settings.clientName, ...args];
			}

			args = ["-p", P4_PORT, ...args];

			args = ["-ztag", "-Mj", ...args];

			const commandString = `p4 ${args.join(" ")}`;

			console.log(`p4: "${commandString}"`);

			let subprocess = childProcess.spawn("p4", args, { env: env });

			// store buffered boutput
			let stdoutData = '';

			subprocess.stdout.setEncoding('utf8');
			subprocess.stdout.on('data', data => stdoutData += data.toString());

			subprocess.stderr.setEncoding('utf8');
			subprocess.stderr.on('data', data => stdoutData += data.toString());

			// error on error (crazy)
			subprocess.once('error', error => reject(new Error(`Failed to run command "${commandString}": ${error}`)));

			// resolve when closed
			subprocess.once('close', code => {
				if (stdoutData.length == 0) {
					resolve([]);
					return;
				}

				try {
					resolve(stdoutData.trimEnd().split("\n").map(x => JSON.parse(x)))
				} catch (err) {
					console.error("Failed to run p4 command: ", args, ": ", err);
					console.error(stdoutData);
					resolve([])
				}
			})
		});
	}

}
