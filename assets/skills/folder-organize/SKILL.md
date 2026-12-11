---
name: folder-organize
description: Sort the loose files in the user's Downloads, Desktop or Documents folder into folders, the way the user already organizes them, after judging each file. Use for requests such as "整理下載目錄", "整理桌面", "幫我把檔案分類", "下載資料夾好亂", "organize my downloads" or "clean up my desktop". Moves only after the user approves, never deletes, and keeps an undo record.
metadata:
  author: Yobi
  version: "1.0.0"
---

# Folder Organize

Sort the loose files at the top level of ONE folder the user named (Downloads, Desktop or Documents; a subfolder of them when named). Judge every file before deciding where it goes. The user approves each move command in a confirmation dialog: that dialog is the consent, so do not ask for permission in prose before sending it.

SURVEY:

- Call `file_list` on the folder first. Each entry has `type` ("folder" or "file"), `size` and `modified`. `project: "git"` marks a folder that is a code repository; a first `{insideProject: path}` means the listed folder itself is inside one.
- A last `{omitted: N}` means N more entries were not listed: organize the listed files first, then list again and continue with what is left. If you stop with files unseen, say how many.
- The subfolders already there ARE the user's scheme: numbered folders (`01_圖片`), a download manager's categories (`Compressed`, `Documents`, `Music`, `Pictures`, `Programs`, `Video`), project names. Reuse them. Never build a second, parallel set of folders beside them.
- When a subfolder's purpose is not clear from its name, `file_list` it once to see what it holds.

LEAVE ALONE:

- The workspace folder Downloads/Yobi and everything in it.
- `desktop.ini` and any dot-prefixed file.
- Code projects: a folder marked `project: "git"`, or one holding project files (`package.json`, `*.sln`, `*.csproj`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `CMakeLists.txt`, `Makefile`). Never sort inside one and never move it. When the folder you were asked to organize starts with `{insideProject}` or holds project files at its top level, move nothing: tell the user it is part of a code project (name the project folder) and stop.
- Shortcuts on the Desktop (`.lnk`, `.url`, `.webloc`, a macOS alias, a Linux `.desktop` launcher): they are where the user expects them.
- Downloads still in progress: `.crdownload`, `.part`, `.download` (Safari), `.tmp`, or a file modified in the last few minutes.
- Folders themselves, and everything inside them. Only the loose top-level files are sorted, unless the user asked for more.
- Scripts, configuration files and portable programs (`.cmd`, `.bat`, `.ps1`, `.yaml`, `.ini`, a program folder) unless they are clearly a downloaded copy: something may point at their current path. Leave them and say why.

IDENTIFY:

- Decide what each file is from its name, extension, size and date.
- When the name does not tell what it is or which project it belongs to, `file_read` it (text, PDF, Word, Excel and PowerPoint are readable; the start is enough). Read only what you need; a folder of 20 files rarely needs more than a handful of reads.
- Never `file_read` a file whose name says it holds a secret (key, token, password, credentials, recovery codes, seed phrase, 密碼, 金鑰, 帳密): judge it by its name. The file tools refuse the common names anyway.
- A file that holds keys, tokens or passwords: never repeat any of the value, not even part of it. Put it in a private folder if the user has one (`私密`, `private`), otherwise leave it, and point it out in the answer.
- Judge archives and programs by their names. Do not run a command just to look inside one.

RULES:

- Group by purpose first, file type second: the quotation, BOM and stack-up PDF of one project belong together, not split into "PDF" and "spreadsheet".
- Use the existing folder names. Create a new folder only when at least two files go into it or it continues the existing numbering, and name it in the user's language.
- Never rename a file, and never delete one. Deleting or renaming is only ever a suggestion in the answer.
- Decide the whole plan before the first command: every file to move, its destination, and every file left in place with its reason.

MOVE:

- One command per batch of at most 40 files (in a chat app, about 20: the whole command must fit one chat message). The user approves each batch; if the user refuses one, stop and send no further batches.
- Windows: `"shell": "powershell"` with the PowerShell pattern, one `@{ f = ...; d = ... }` row per file. Inside single quotes, double every quote mark PowerShell reads as one: `'` becomes `''`, and a typographic `’` (also `‘ ‚ ‛`) becomes `’’`.
- macOS and Linux: `"shell": "/bin/sh"` whatever the login shell is, with the sh pattern: one `folder|file name` line per file between `<<'EOF'` and `EOF`, the name exactly as listed, nothing escaped. Leave a file whose name has a line break or a tab.
- List every file by its full name; never select files by extension or wildcard.
- The patterns skip a file whose source is gone or whose destination already has that name, so nothing is ever overwritten, and a file that fails to move (open in another program) is reported, not logged. No delete command of any kind.
- Every move actually made is appended to ONE undo record in the workspace folder where the command runs (`.csv` on Windows, tab-separated `.tsv` on macOS and Linux). The first batch names it with the time as in the pattern and prints the name; every later batch writes that printed name literally.
- If a batch is refused before it was shown (the result says `refused before it ran`) because a file name in it looks like a hidden or credential path (a name with a ` .word` such as `C# 12 and .NET 8.pdf`, or a tool name such as `procdump`), send the batch once more without that file, never with the name rewritten, and list the file as left in place with the reason. Any other refusal ends the moving.
- Set `doing` to a short line in the user's language, such as "把 Downloads 的 12 個檔分到 4 個資料夾".
- Pattern (paths and names from `file_list`; the source folder is the folder being organized):

```powershell
$src = 'C:\Users\me\Downloads'
$log = Join-Path (Get-Location).Path ('organize-undo-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.csv')
$moves = @(
  @{ f = 'Type2BP_EVK_BOM_RevA.csv'; d = 'Type2BP' }
  @{ f = 'Bob''s notes.txt'; d = 'Documents' }
)
$done = @(); $skipped = @()
foreach ($m in $moves) {
  $from = Join-Path $src $m.f; $dir = Join-Path $src $m.d; $to = Join-Path $dir $m.f
  if (-not (Test-Path -LiteralPath $from)) { $skipped += "$($m.f) (gone)"; continue }
  if (Test-Path -LiteralPath $to) { $skipped += "$($m.f) (name taken in $($m.d))"; continue }
  try {
    New-Item -ItemType Directory -Force -Path $dir -ErrorAction Stop | Out-Null
    Move-Item -LiteralPath $from -Destination $to -ErrorAction Stop
    $done += [pscustomobject]@{ From = $from; To = $to }
  } catch { $skipped += "$($m.f) ($($_.Exception.Message))" }
}
if ($done.Count) { $done | Export-Csv -LiteralPath $log -NoTypeInformation -Encoding utf8 -Append }
"moved $($done.Count); skipped $($skipped.Count): $($skipped -join '; '); log $log"
```

```sh
src='/Users/me/Downloads'
log="$PWD/organize-undo-$(date +%Y%m%d-%H%M%S).tsv"
moved=0; skipped=''
while IFS='|' read -r d f; do
  [ -n "$f" ] || continue
  from="$src/$f"; dir="$src/$d"; to="$dir/$f"
  if [ ! -e "$from" ]; then skipped="$skipped; $f (gone)"; continue; fi
  if [ -e "$to" ]; then skipped="$skipped; $f (name taken in $d)"; continue; fi
  if err=$(mkdir -p "$dir" 2>&1 && mv -n "$from" "$to" 2>&1) && [ -e "$to" ] && [ ! -e "$from" ]; then
    printf '%s\t%s\n' "$from" "$to" >> "$log"; moved=$((moved + 1))
  else skipped="$skipped; $f (could not move${err:+: $err})"; fi
done <<'EOF'
Type2BP|Type2BP_EVK_BOM_RevA.csv
Documents|Bob's notes.txt
EOF
printf '%s\n' "moved $moved; skipped:${skipped#;}; log $log"
```

VERIFY:

- After the last batch, `file_list` the folder again and compare it with the plan. Report a file that did not move as not moved, with the reason the command printed.
- Take file names for the answer from `file_list`, not from the command's printed output: long names can be masked there.

UNDO:

- When the user asks to undo, move every row of that undo record back with ONE command that reads the record itself (`Import-Csv`, or `read` in sh; do not `file_read` it and retype the names: long names come back masked). Set the source folder to the one that was organized: the pattern only moves rows whose both paths are inside it, so the dialog shows what the undo can touch. Report the skipped rows. Folders the organizing created stay; mention the empty ones.

```powershell
$src = 'C:\Users\me\Downloads'
$log = Join-Path (Get-Location).Path 'organize-undo-20261209-101500.csv'
$back = 0; $skipped = @()
foreach ($r in (Import-Csv -LiteralPath $log)) {
  $from = [IO.Path]::GetFullPath($r.From); $to = [IO.Path]::GetFullPath($r.To)
  if (-not $from.StartsWith("$src\", 'OrdinalIgnoreCase') -or -not $to.StartsWith("$src\", 'OrdinalIgnoreCase')) { $skipped += "$to (outside $src)"; continue }
  if (-not (Test-Path -LiteralPath $to) -or (Test-Path -LiteralPath $from)) { $skipped += "$to (gone, or the name is taken again)"; continue }
  try { Move-Item -LiteralPath $to -Destination $from -ErrorAction Stop; $back++ } catch { $skipped += "$to ($($_.Exception.Message))" }
}
"moved back $back; skipped $($skipped.Count): $($skipped -join '; ')"
```

```sh
src='/Users/me/Downloads'
log="$PWD/organize-undo-20261209-101500.tsv"
back=0; skipped=''; tab=$(printf '\t')
while IFS="$tab" read -r from to; do
  case "$from|$to" in *'/../'*|*'/..'|*'/..|'*) skipped="$skipped; $to (outside $src)"; continue ;; esac
  case "$from" in "$src"/*) ;; *) skipped="$skipped; $to (outside $src)"; continue ;; esac
  case "$to" in "$src"/*) ;; *) skipped="$skipped; $to (outside $src)"; continue ;; esac
  if [ ! -e "$to" ] || [ -e "$from" ]; then skipped="$skipped; $to (gone, or the name is taken again)"; continue; fi
  if err=$(mv -n "$to" "$from" 2>&1) && [ -e "$from" ] && [ ! -e "$to" ]; then back=$((back + 1))
  else skipped="$skipped; $to (could not move back${err:+: $err})"; fi
done < "$log"
printf '%s\n' "moved back $back; skipped:${skipped#;}"
```

NO SHELL:

- When this run cannot run commands, or the user refused one, give the plan in the answer's format and say that moving the files needs permission to run commands. Do not tell the user to move the files by hand.

OUTPUT RULES (critical):

- Write in the user's language. No tables: they do not show in chat apps.
- First, what moved: one short heading per destination folder, with its files listed under it.
- Then the files left in place, each with its reason.
- Then what you noticed, as suggestions only: files that seem to hold credentials (never their content), duplicates, installers that look already used, empty folders.
- End with where the undo record is, and that saying "還原" (or "undo") moves everything back.
- End with the last section.
