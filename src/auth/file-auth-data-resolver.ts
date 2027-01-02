import { randomUUID } from "crypto";
import { accessSync, closeSync, constants, fchmodSync, fstatSync, fsyncSync, ftruncateSync, openSync, readFileSync, realpathSync, statSync, unlinkSync, writeSync } from "fs";
import { dirname, resolve } from "path";
import { ABCAuthDataResolver, AuthData, isTokenText } from "./auth-data";
import { logger } from "../utils/logging";

/** Longer than a refresh can take: an older lock was left by a process that died. */
const LOCK_STALE_MS = 60_000;

const errorCode = (error: unknown) => (error instanceof Error && "code" in error ? error.code : undefined);

export class FileAuthDataResolver extends ABCAuthDataResolver {
    private authFile: string;
    private warnedMode = false;

    constructor(authFile: string = "auth.json") {
        super();
        // Absolute from the start: after a chdir the new tokens would land in another folder
        this.authFile = resolve(authFile);
    }

    override assertWritable(): void {
        try {
            closeSync(openSync(this.authFile, "r+"));
        } catch (error) {
            if (errorCode(error) !== "ENOENT") throw error;
            accessSync(dirname(this.authFile), constants.W_OK);
        }
    }

    /** One refresh at a time among the processes that share the file: each of them kills the token the others hold. */
    override async exclusive<T>(refresh: () => Promise<T>): Promise<T> {
        const lock = `${this.realFile()}.lock`;
        const owner = randomUUID();
        const locked = await this.takeLock(lock, owner);
        try {
            return await refresh();
        } finally {
            try {
                if (locked && readFileSync(lock, "utf-8") === owner) unlinkSync(lock);
            } catch {
                // Already taken over as stale
            }
        }
    }

    /** Behind a symlink, so that everyone who opens the file takes the same lock. */
    private realFile(): string {
        try {
            return realpathSync(this.authFile);
        } catch {
            return this.authFile;
        }
    }

    /**
     * False if the lock cannot be had: the folder is read-only (a mounted single file) or a lock in it cannot be
     * removed. Refreshing without it beats not refreshing, so the wait has an end whatever the clock says.
     */
    private async takeLock(lock: string, owner: string): Promise<boolean> {
        const started = performance.now();
        let warned = false;
        for (let refused = 0; refused < 10 && performance.now() - started < LOCK_STALE_MS + 5_000; ) {
            try {
                this.createLock(lock, owner);
                return true;
            } catch (error) {
                const held = errorCode(error) === "EEXIST";
                // Windows answers EPERM for a moment while the previous lock is being deleted
                if (!held && process.platform !== "win32") break;
                if (!held || !this.dropStaleLock(lock)) refused++;
            }
            if (!warned && performance.now() - started > 3_000) {
                warned = true;
                logger.warn(`Waiting for another process to refresh ${this.authFile}`);
            }
            await new Promise((done) => setTimeout(done, 50));
        }
        logger.warn(`Refreshing without a lock: could not take ${lock}`);
        return false;
    }

    private createLock(lock: string, owner: string): void {
        const fd = openSync(lock, "wx", 0o600);
        try {
            writeSync(fd, owner);
        } catch (error) {
            // A full disk: an empty lock left behind would hold everyone up
            closeSync(fd);
            unlinkSync(lock);
            throw error;
        }
        closeSync(fd);
    }

    /** False if the lock is stale but cannot be removed. */
    private dropStaleLock(lock: string): boolean {
        try {
            // Far in the future means the clock was set back, and the lock would never get old
            if (Math.abs(Date.now() - statSync(lock).mtimeMs) > LOCK_STALE_MS) unlinkSync(lock);
            return true;
        } catch (error) {
            return errorCode(error) === "ENOENT";
        }
    }

    loadAuthData(): AuthData {
        let text: string;
        try {
            text = readFileSync(this.authFile, "utf-8");
        } catch (error) {
            if (errorCode(error) === "ENOENT") {
                logger.debug(`Auth file (${this.authFile}) wasn't found, using blank values (anonymous access mode)`);
                this.authData = new AuthData();
                return this.authData;
            }
            throw error;
        }
        let data: AuthData;
        try {
            // Notepad and PowerShell put a BOM in front
            data = new AuthData(JSON.parse(text.replace(/^\uFEFF/, "")));
        } catch {
            // JSON.parse quotes the input in its message, and the input is tokens
            throw new Error(`Auth file (${this.authFile}) is not valid JSON`);
        }
        for (const token of [data.access_token, data.refresh_token, data.device_id]) {
            if (token && !isTokenText(token)) throw new Error(`Auth file (${this.authFile}) has a malformed token`);
        }
        this.authData = data;
        return this.authData;
    }

    /**
     * Rewrites the file in place: works through symlinks, single-file mounts and files other processes hold
     * open, and keeps a Windows ACL set on the file. On POSIX the file is made owner-only.
     */
    saveAuthData(): void {
        if (this.authData.anonymous) return;
        const text = Buffer.from(JSON.stringify(this.authData.toDict(), null, 2), "utf-8");
        // "r+" and truncate rather than "w": Windows refuses "w" on a hidden file
        let fd: number;
        try {
            fd = openSync(this.authFile, "r+");
        } catch (error) {
            if (errorCode(error) !== "ENOENT") throw error;
            fd = openSync(this.authFile, "wx", 0o600);
        }
        try {
            if (process.platform !== "win32") {
                try {
                    fchmodSync(fd, 0o600);
                } catch {
                    // A file owned by someone else cannot be chmod-ed; the write itself matters more
                    if (!this.warnedMode) logger.warn(`Could not make ${this.authFile} owner-only`);
                    this.warnedMode = true;
                }
            }
            // Over the old text, padded to its length, and cut only then: a crash or a full disk must not leave an empty file
            const bytes = Buffer.concat([text, Buffer.alloc(Math.max(0, fstatSync(fd).size - text.length), " ")]);
            // writeSync may write less than asked (full disk, network filesystems): a cut-off file is not saved
            for (let offset = 0; offset < bytes.length; ) {
                const written = writeSync(fd, bytes, offset, bytes.length - offset, offset);
                if (written <= 0) throw new Error(`Could not write ${this.authFile}`);
                offset += written;
            }
            ftruncateSync(fd, text.length);
            fsyncSync(fd);
        } finally {
            closeSync(fd);
        }
    }
}