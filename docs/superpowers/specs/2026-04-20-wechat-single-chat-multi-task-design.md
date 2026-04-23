# WeChat Single-Chat Multi-Task Design

## Goal

Keep the current single WeChat bot entry stable, but allow one WeChat chat to run multiple independent tasks in parallel. Each task must have its own number, progress, agent session, workspace, result files, and resend state so progress and files never get mixed.

## Background

- The current stable bridge already supports:
  - useful progress updates with `SKILL` names
  - automatic file return to WeChat
  - pending resend when final delivery fails
- The current platform does not support adding a second independent bot entry for the same WeChat account without disconnecting the existing one, so "multiple chat windows" must be solved inside one chat.
- The current runtime serializes work by `userId` in `wechat-acp`, so the same chat can only process one task at a time today.

## Constraints

- The existing single-bot workflow must remain the default and must stay recoverable from the stable backup.
- File return has higher priority than extra progress text.
- Progress messages must stay restrained: useful, short, and task-specific.
- If a file is generated, the bridge must try to send the file back to WeChat automatically.
- If no file exists, the bridge should send text or links.
- The user should not need to type shell commands to operate the bot.

## User-Facing Model

### Core rule

One WeChat chat can contain many tasks at once. Every new full request creates a new task automatically unless the message explicitly targets an existing task.

### Task numbering

- New tasks are numbered in creation order: `1号`, `2号`, `3号`.
- Task numbers are scoped to one WeChat user chat.
- Task numbers do not get reused during the same runtime history.

### Message routing rules

- A new full request creates a new task.
- Messages like `继续1号`, `查2号进度`, `取消3号`, `补发1号`, `把这个文件给2号处理` target an existing task.
- An explicit follow-up to an existing task may target an active task or a terminal task. If the targeted task was already `completed`, `failed`, or `cancelled`, that follow-up reopens the same task record and keeps using the same task workspace.
- If there is only one active task, short follow-ups like `继续`, `改短一点`, `到哪一步了` may default to that task.
- If there are multiple active tasks and the message does not clearly reference one task, the bridge must not guess. It should return a short task list and ask the user to specify the task number.

### Built-in chat commands

- `任务列表`: show active and recently finished tasks with status.
- `查N号进度`: return the latest meaningful progress for task `N`.
- `继续N号`: send a follow-up instruction to task `N`.
- `取消N号`: cancel task `N`.
- `补发N号`: resend only task `N`'s stored result.
- `清理已完成任务`: remove local metadata and task folders for terminal tasks that no longer need resend.

### Attachments

- A file-only inbound message does not create a task by itself.
- A file-only inbound message is stored as a short-lived pending attachment bundle.
- The next text message can:
  - create a new task with that attachment
  - bind the attachment to an existing task by explicit task number
- If multiple active tasks exist and the user sends an attachment plus an ambiguous text follow-up, the bridge must not guess which task should receive the file.

## Interaction Design

### Task creation acknowledgement

When a new task is created, the bridge should send one short acknowledgement like:

`已创建 2号任务。SKILL：\`web-access\` + \`gongwen-paiban\`。开始处理。`

### Progress style

- Every progress message must include the task number.
- `SKILL` names should still be surfaced, but always followed by useful explanation text.
- Progress should be capped to key milestones:
  - task created
  - skills identified
  - reading attachment / researching / formatting / generating / exporting
  - failed or completed
- Do not emit a message for every `SKILL.md` read or every trivial tool call.

### Status queries

- If exactly one task is active, `进度如何` or `到哪一步了` returns that task's current stage and latest meaningful progress.
- If multiple tasks are active, the same message returns a compact list such as:
  - `1号：查资料`
  - `2号：生成 Word`
  - `3号：等待你指定附件`

### Result delivery

- If the task generated files, send files first.
- After successful file delivery, optionally send one short confirmation line.
- If the task has no file output, send text or links directly.
- A new task must never trigger resend of an old task's result.

## Runtime Architecture

### Per-chat task registry

Each WeChat user chat gets one registry containing:

- `nextTaskNumber`
- `tasks`
- `pendingAttachmentBundle`
- lightweight chat-level preferences such as concise or detailed progress mode

### Task record

Each task stores:

- task number
- owning `userId`
- synthetic session key
- status
- created / updated timestamps
- original request text
- current route decision
- inferred `SKILL` label
- isolated task workspace path
- latest meaningful progress text
- latest stage
- result files
- pending resend payload
- failure reason
- delivery status

### Session key model

To break the current per-user serialization, the bridge will stop treating `userId` as the ACP session key. Instead, each task gets a synthetic key such as:

`<wechat-user-id>::task-0002`

This synthetic key is used for:

- ACP session creation
- agent subprocess ownership
- per-task queueing
- cancellation
- callback routing

The actual WeChat `userId` remains unchanged for inbound and outbound messaging.

### Isolated task workspace

Each task gets an isolated working directory such as:

`D:\wechat-codex-workspace\tasks\task-0002`

This workspace contains:

- task-local inbox files
- generated result files
- intermediate artifacts
- task metadata snapshot if needed

This prevents one task's generated files from being mistaken for another task's delivery candidate.

### Result detection

Result file detection must run inside the task workspace, not the global workspace. That allows automatic file return to stay simple and prevents accidental resend of another task's output.

### Persistence

Task metadata and pending resend state must be persisted on disk so the bridge can:

- answer `任务列表`
- answer `查N号进度`
- resend `补发N号`
- recover cleanly after restart

## Status Model

Each task uses the following statuses:

- `queued`: created but not yet running
- `running`: agent is actively processing
- `waiting_user`: blocked on user clarification or attachment binding
- `delivering`: result is being returned to WeChat
- `completed`: result fully delivered
- `failed`: task failed
- `cancelled`: task was cancelled by user

Only `queued`, `running`, `waiting_user`, and `delivering` count as active tasks.

Explicit user follow-up to a terminal task may move that task back into `queued` and then `running`.

## Delivery and Resend Rules

### Pending resend storage

Pending resend data must be stored per task, not per user.

Only keep:

- file paths
- one short summary line
- failure reason

Do not store long internal process narration in the resend payload.

### Automatic resend

If a task result failed to return because of context expiration or a temporary send failure:

- keep the task in a resendable state
- allow `补发N号` to resend it directly
- if there is no active task, there is exactly one resendable task, and the user asks `进度如何` or `生成结束了吗`, the bridge should prefer auto-resending that pending result before only answering with text
- if multiple resendable tasks exist, the bridge must not guess; it should list those task numbers and ask the user to choose one

### File-first rule

The bridge must not send a separate "正在回传微信" progress line before file upload. It should try file delivery first, then send a short confirmation after success if needed.

## Cancellation Rules

### `取消N号`

- If task `N` is `queued`, remove it immediately and mark it `cancelled`.
- If task `N` is `running`, mark cancellation requested, stop future progress delivery, and terminate that task's agent session.
- If task `N` is `waiting_user`, mark it `cancelled`.
- If task `N` is `delivering`, do not start new delivery attempts after cancellation; if a file was already sent, report partial completion clearly.
- If task `N` is already `completed`, reply `该任务已经完成，无需取消。`
- If task `N` is already `failed` or `cancelled`, reply with its current terminal state.

Cancellation of one task must never affect another task's session or resend queue.

## Failure and Recovery Rules

### Restart recovery

On launcher restart:

- tasks previously marked `running` or `delivering` must be converted to `failed`
- the failure reason should state that the bridge was restarted before task completion
- already stored files and resend payloads must remain available

### Ambiguous follow-up

If multiple active tasks exist and a follow-up cannot be mapped safely:

- do not guess
- return a compact task list
- ask the user to specify the task number

### Missing resend file

If `补发N号` is requested but the file no longer exists locally:

- clear the stale resend entry
- tell the user that the stored file is no longer available

## Acceptance Criteria

### Functional acceptance

The feature is acceptable only if all of the following work in one WeChat chat:

1. Create `1号任务` and `2号任务` from two different full requests.
2. Both tasks run in parallel instead of forcing the second one to wait for the first.
3. Progress messages always show the correct task number and never mix stages across tasks.
4. `查1号进度` returns only task `1`'s state.
5. `任务列表` returns a compact overview of current tasks.
6. If task `1` produces a `.docx` and task `2` produces a `.pdf`, each file is returned to WeChat under the correct task.
7. If one task's final delivery fails, `补发N号` resends only that task's result.
8. `取消2号` stops task `2` without affecting task `1`.
9. A new task never resends an old task's stored output by accident.
10. After a bridge restart, completed tasks remain queryable and resendable, while interrupted running tasks are marked failed.

### Non-goals

This design does not attempt to:

- create multiple independent WeChat bot contacts for the same account
- change the upstream `wechat-acp` product model beyond the minimum needed for per-task session keys
- build a GUI task dashboard outside WeChat chat itself
