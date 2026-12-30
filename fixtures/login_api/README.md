# Login API fixture

The fixture contains a deterministic authentication bug. The valid credentials
`admin` / `secret` incorrectly return `False`.

Run the fixture checks from an isolated copy with:

```text
python -m unittest discover -s .
```

Use `python3` instead of `python` on systems where that is the Python 3 command.
The mock backend replaces `app.py` with the corrected implementation in the
isolated workspace; the source fixture is never edited.
