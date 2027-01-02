# Changelog

Sections become GitHub releases on their own, see `.github/workflows/release.yml`. Versions up to 0.5.0 are described in the
[releases](https://github.com/beekamai/boosty-api/releases).

## 0.7.0

Every method was compared with the current Boosty web client, and every module was checked for ways to lose data. Most of this release is what that turned up.

### Check before updating

- **Broken answers are errors everywhere.** Income, statistics, search, account, targets and notifications used to read an empty body as "no donations" or a balance of 0. They throw `TypeError` now, like subscribers and posts since 0.6.0.
- **A web page with status 200 is a `BoostyError`.** An anti-bot page used to count as success: `sendMessage` and `posts.delete` reported work that never happened. Writes do not follow redirects any more.
- **Requests stop after 60 seconds.** `new API({ timeoutMs })` changes the limit, 0 removes it.
- **`getDeferredAccess().data` is `null`** for a post without deferred access, it used to be an empty object. `updateDeferredAccess` can return `null` too, if Boosty answers without the settings.
- **`updateDialogSettings` switches the wider circles off** when you narrow who may write. `{ sendMsgLevelId: 42 }` used to leave "everyone" on.
- **`income.postSalesDays` and `bundleSalesDays`** are typed as day numbers, which is what Boosty sends.
- **`getVideoSizes` uses Boosty's quality names** (`full_hd`, `high`) where it used to pass on the player's own (`full`, `hd`), skips qualities that are not ready and puts the HLS link last.
- **`boosty-api login --cookie`** keeps an existing session unless you pass `--force`.

### Sessions no longer get lost

A Boosty refresh token works once, so each of these used to end in a new login:

- the file with the tokens was read-only: the refresh is not even started now;
- several processes or clients shared one `auth.json`: they refresh in turn and pick up each other's tokens;
- the file was rolled back to older tokens: the live ones are used. A new login in the file still replaces the old account;
- the program changed its working folder: the file path is fixed at the start;
- a 401 inside `onRefresh` hung every request for good;
- an answer without a lifetime caused a refresh per request.

`console.dir` no longer prints the tokens, and they are not sent on to another host by a redirect.

### New

- `blog`: `addToBlacklist`, `removeFromBlacklist`, `tags`, `subscriberProfile`, `setSubscriberNote`, `update`, `setReactions`, `setReactionsEnabled`, `follow`, `unsubscribe`.
- `bundles`: `createDraft`, `edit`, `addPosts`, `removePost`, `publish`, `resetDraft`, `delete`.
- `messaging`: `dialog` with the latest messages, `deleteMessages`, `markMessageRead`, `broadcastAudience` and `broadcast`, which needs a stated audience.
- `media`: `upload` for images, audio and files, `counters`, filters in `list`.
- `api.promos`, `api.showcase`, `api.catalog`, and `api.streams` with everything a chat moderator bot needs.
- `blog.subscribers` filters by `status`, `levelIds` and `userIds`. `withFollowers` is deprecated: the web client does not send it, and live it changed nothing.
- `messaging.messages(id, { reverse: true })` reads from the newest message back. Without it Boosty starts from the oldest one, as it always did. `dialogs` sorts and searches.
- `BoostyError.retryAfter`, `signal` in `api.request`, `blockEnd()` for paragraphs in messages.

The new reads were run against a live account, except `streams.chat`, which needs a stream, and `broadcastAudience`. All new writes are experimental: their format comes from the web client and has not been run against a live blog.

### Fixed

- `renderText` keeps mentions and smiles. They used to split the line, drop the name and shift the styles after them. Strikethrough and code are entities now.
- `EditedPost.fromPost` no longer turns Boosty's automatic teaser background into one picked by the author, and marks broken attachments the way the web client does.
- `blog.poll` and `stats.post` return the poll and the numbers, both were one level deeper.
- Report kinds, event kinds, sort keys and row fields are typed, and so are the rows of `user.subscriptions`.
- Fields that Boosty never sends are deprecated: `Dialog.unreadCount`, `chatId` and `isBlocked`, `Message.author`, `Subscriber.levelId`.
- Examples: a repeated backup no longer replaces a saved post with a "no access" note, nobody is greeted twice after a timeout, and an interrupted donation export is not written.

## 0.6.0

Creating and editing posts works as written: the price, the level and the text you pass are what Boosty gets. Code that writes posts needs a look before the update.

Thanks to @krasnovmv for #10, which found and fixed most of this.

### Check before updating

- **`new NewPost({ price: 0 })` now publishes a free post.** The constructor used to overwrite the title, price, tags and comment settings passed to it with its defaults, so the price was 300 whatever you passed.
- **`EditedPost` has no defaults**, and `posts.update` throws `TypeError` before sending anything if `title`, `price`, `tags`, `deny_comments` or `subscription_level_id` is missing. Pass `null` for no level, or build the whole state with the new `EditedPost.fromPost(post, changes)`. A `NewPost` is refused there.
- **`posts.update` sends only what you gave it.** `data`, `teaser_data` and `wait_video` left out used to go out as empty values. Pass `[]` to clear the body or the teaser.
- **`posts.create` refuses** a missing or broken price, `tags` that are not a string, a level that is `undefined`, and a level under a wrong name. Without `subscription_level_id` the post has no level, as before.
- **Deferred access:** `getDeferredAccess().data` holds the settings themselves, they used to be one level deeper. `updateDeferredAccess` sends the form of the web client and needs `price`, `applyTime`, `isCommentsDenied` and a level (`subscriptionLevelId`, `null` for none, or `subscriptionLevel` as read).
- **A list that did not arrive is an error.** `blog.subscribers`, `blog.blacklist`, `blog.subscriptionLevels`, `feed.posts` and the lists of posts, comments, media, dialogs and messages throw `TypeError` on an empty body, an HTML stub or a changed schema. An empty array means that Boosty sent an empty list. Search is as tolerant as before.
- **Types are stricter:** `bundle_ids` is `string[]`, level and poll ids are numbers, and blocks from `buildMessage` always have a `type`.

### New

- `posts`: `pin`, `unpin`, `getDraft`, `saveDraft`, `deleteDraft`, `publishDraft`, `deleteDeferredAccess`.
- `comments`: `update`, `delete`, `restore`.
- `api.bundles`: `list`, `get`, `posts`.
- Posts take `subscription_level_id`, `poll_id`, `bundle_ids`, `deny_reactions`, `is_showcase_visible`, `has_ai_content` and `has_ai_content_by_moderator`. They used to be dropped without a word.
- `posts.list` takes `onlyAllowed` and `order` (`asc`, `desc`), `blog.subscriptionLevels` takes `showDeleted`.
- `feed.posts` takes `onlyFree`, `onlyBought`, `commentsLimit`, `fromTs`, `toTs` and `tagIds`.
- Types: reactions `moai` and `skull`, `Post.hasAIContent`, and exported `PostDraft`, `Bundle`, `BundlePostsResponse`, `FeedPostsOptions`, `ListPostsOptions` and `ListCommentsOptions`.

All new writes are experimental: their format comes from the web client and has not been run against a live blog. Reads were checked live.

### Fixed

- `comments.create` sends `replyToId` as `reply_id`, the field the web client uses. If both are given, `replyId` wins.
- A malformed item inside a list is skipped with a warning instead of breaking the page.
- A write that went through no longer throws on an empty answer, so a retry does not create a second post, comment or dialog.
- `text` and `url` in a response no longer break `Post`.
