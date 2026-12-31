import { listItems } from "./list";
import { BaseObject } from "./base";
import { BaseUser } from "./users";

export class BlacklistedUser extends BaseUser {
    declare blacklistedAt?: number;
}

export class BlacklistResponse extends BaseObject {
    declare data: BlacklistedUser[];

    constructor(data: Record<string, any> | null = {}) {
        super(data ?? {});
        this.data = listItems(data?.data, BlacklistedUser);
    }
}
