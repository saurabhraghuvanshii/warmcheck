# Warm Check

The project context, layout, rules and conventions are in AGENTS.md, imported here:

@AGENTS.md

## The rules that matter most

- Never run `git commit` or `git push`, and never create branches, tags, remotes or pull requests. The owner commits. Leave changes in the working tree and summarise them.
- Never deploy to or change AWS (`sam deploy`, `sam delete`, `sam sync`, mutating `aws` commands) unless the owner asks for that step in this conversation.
- Keep `.plan/` out of git. Work through it in phase order, and update the status table in `.plan/README.md` as steps are finished or verified.
- Run `npm test` before saying something works, and say what you did not verify.
- The missed check-in email is the one feature that must always work. Don't trade it for anything.
