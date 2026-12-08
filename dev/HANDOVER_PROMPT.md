# Handover prompts (reusable for any project)

## A. In the old session: write the handover

```
We are moving this project to a new session. Write a handover file at
<REPO>/dev/CONTEXT.md that lets a fresh session continue with no other
context. Before writing:
1. Check the repo: branch, uncommitted changes, unpushed commits, how local
   and remote branches relate. Commit or list anything not yet saved; tell
   me exactly which commands I must run (push, pull, PR) if you cannot.
2. Run the tests and the linter and note the result.
Then write, compressed to what a developer needs (no history of how we got
there unless it explains a decision):
- State: version, branches, last commits, test status, what is pushed.
- What the project does: inputs, outputs, main commands.
- Layout: each module or folder, its size and its job, one line each.
- Design decisions and the reasons for them, especially non-obvious ones
  and anything we fixed twice.
- My conventions and preferences (writing style, IP rules, commit format,
  versioning, what must never be committed).
- Environment notes: what the tools can and cannot do (push, delete,
  network), workarounds that worked, things that went wrong and must not be
  repeated.
- Open work: numbered, with enough detail to start each item.
Keep it under about 250 lines, plain markdown, no confidential data (no
customer, board or part names). Then tell me what you could not save.
```

## B. In the new session: pick it up

```
Continue the project in <REPO> (GitHub <OWNER/REPO>, branch <BRANCH>).
Read dev/CONTEXT.md first, then README.md. Before changing anything:
1. Check the repo state against section 1 of CONTEXT.md and tell me what
   differs (new commits, uncommitted files, branches).
2. Set up the environment (<uv sync / pip install ...>) and run the tests.
3. Summarise in five lines what you understood and what you would do next
   from the open-work list, then wait for my go.
Follow the conventions in CONTEXT.md section 5 throughout. Keep
dev/CONTEXT.md up to date when state, decisions or open work change, and
commit it with the work.
```

## C. Notes

- Keep CONTEXT.md in the repo, so it travels with the code and its history
  shows how the project's state changed.
- Put the same conventions (writing style, IP rules) in the assistant's
  memory or project instructions too, so they apply before the file is read.
- A fresh session gets the repo through a connected folder or a cloned
  repository; link GitHub if the session should push and open PRs.
