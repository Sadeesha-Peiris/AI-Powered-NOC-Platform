# Start Here — Publish This Project With GitHub Desktop (Windows)

**Important:** GitHub's *Import Repository* page imports from another Git URL. This download is a ZIP folder, so **extract it first** and use **GitHub Desktop** instead.

1. Create a GitHub account and verify your email at https://github.com if you haven't already.
2. Install **GitHub Desktop** from https://desktop.github.com/ and sign in.
3. Extract `AI-Powered-NOC-Platform-GitHub-Starter.zip`. Open the extracted `AI-Powered-NOC-Platform` folder and check you can see `README.md` and `monitoring/` directly inside it. Avoid an extra nested folder.
4. In GitHub Desktop: **File → Add Local Repository… → Choose…** select the extracted `AI-Powered-NOC-Platform` folder.
5. If GitHub Desktop says this is **not a Git repository**, select **Create a repository here**; repository name `AI-Powered-NOC-Platform`, local path is the extracted project folder, and do not initialize a second README/gitignore/license if offered. Confirm creation.
6. Commit the starter files if they appear under **Changes**: summary `Initial NOC project structure and monitoring modules` → **Commit to main**.
7. Select **Publish repository**. Keep `AI-Powered-NOC-Platform` as the name, set **Private**, choose your account, then publish. Check the GitHub page shows README and module folders.
8. In the website repository, open **Settings → Collaborators** (may appear as `Collaborators and teams` or `Access`), invite the **other four members** by GitHub username, and ask them to accept.
9. For changes, each member creates a branch `feature/<module>-<short-task>`, edits only their module and shared contracts as agreed, commits, pushes and opens a Pull Request targeting `main`.

**Do not use GitHub's website Upload Files to upload the ZIP unchanged** — that leaves a ZIP file rather than an unpacked source repository.

See `docs/github-settings.md` for recommended safe options and `CONTRIBUTING.md` for teamwork steps.
