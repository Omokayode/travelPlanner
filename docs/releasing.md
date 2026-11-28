# Writing a release

Every version gets release notes here **in the same change that bumps the version**.

1. Bump the version in `package.json` and `package-lock.json` (top two `"version"` lines):
   new features → minor (1.10.0 → 1.11.0), fixes only → patch (1.10.0 → 1.10.1).
2. Add `docs/releases/<version>.md`:

    ```markdown
    # 1.11.0 — Short title

    *Released YYYY-MM-DD*

    ## New
    - What a user can now do, in plain words.

    ## Improved / Fixed
    - What changed or was broken, and how it behaves now.

    ## Upgrading
    - Database changes (they run on start), new settings or environment variables, or "Nothing to do".
    ```

3. Add a row at the top of the table in `docs/releases/index.md`, add the page to `nav` in
   `mkdocs.yml` (newest first), and update "Current version" on the home page.
4. Check it builds: `pip install -r docs/requirements.txt && mkdocs build --strict`
   (or `mkdocs serve` to preview at http://127.0.0.1:8000).

Pushing to `main` publishes the site through GitHub Pages (`.github/workflows/docs.yml`).

Keep these notes about the app. Nothing about a particular server — no host names, addresses or
backup files; this repository is public.
