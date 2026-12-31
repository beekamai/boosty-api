import { BaseObject } from "./base";

/** Request body for updating deferred access to a post. */
export class EditedDeferredAccess extends BaseObject {
    declare isCommentsDenied: boolean;
    declare price: number;
    declare applyTime: number;
    declare reactionsDisabled?: boolean;
    declare isShowcaseVisible?: boolean;
    declare subscriptionLevelId?: number;
}

export class DeferredAccess extends EditedDeferredAccess {
    declare post?: { id: string };
}

export class DeferredAccessResponse extends BaseObject {
    declare data: DeferredAccess;

    constructor(data: Record<string, any> | null = {}) {
        super(data ?? {});
        const value = data && "data" in data ? data.data : data;
        this.data = new DeferredAccess((value && "deferredAccess" in value ? value.deferredAccess : value) ?? {});
    }
}
