
export type Action = "add" | "edit" | "delete" | "branch" | "integrate";

export interface FileState {
	action: Action,
	change: string,
	type: "text" | string,
	haveRev: number,
	depotFile: string,
	rev: number
}

/** 
 * Interface for `p4 opened -a {file}`
 */
export interface Open extends FileState {
	clientFile: string,
	user: string,
}

export interface Where {
	depotFile: string,
	clientFile: string,
	path: string
}
