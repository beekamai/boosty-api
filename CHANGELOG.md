# Changelog

Sections become GitHub releases on their own, see `.github/workflows/release.yml`. Versions up to 0.5.0 are described in the
[releases](https://github.com/beekamai/boosty-api/releases).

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
