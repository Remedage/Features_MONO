from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]

home = root / "apps/sched/src/pages/home.tsx"
text = home.read_text(encoding="utf-8")

if "useAlert" not in text:
    text = text.replace(
        "import { createBlankDraft, DEFAULT_TIME_ZONE, KINDS } from '../lib/schedule-ui.ts'",
        "import { useAlert } from '../../../packages/ui-kit/src/components/alert-toast'\n"
        "import { createBlankDraft, DEFAULT_TIME_ZONE, KINDS } from '../lib/schedule-ui.ts'",
    )

if "const alert = useAlert()" not in text:
    text = text.replace(
        "function Home() {\n  const navigate = useNavigate()\n",
        "function Home() {\n  const alert = useAlert()\n  const navigate = useNavigate()\n",
    )

text = text.replace("  const [formError, setFormError] = useState('')\n", "")
text = text.replace("  const [patientError, setPatientError] = useState('')\n", "")


def replace_setter(src: str, setter: str, method: str) -> str:
    def repl(m: re.Match[str]) -> str:
        arg = m.group(1).strip()
        if arg in ("''", '""'):
            return ""
        return f"alert.{method}({arg})"

    return re.sub(rf"{setter}\(([^)]*)\)", repl, src)


text = replace_setter(text, "setFormError", "error")
text = replace_setter(text, "setPatientError", "error")

# Toast non-empty session/data/template/import notices while keeping state.
for setter, method in [
    ("setSessionError", "error"),
    ("setDataError", "error"),
    ("setTemplateNotice", "success"),
    ("setPatientImportNotice", "info"),
]:
    def repl(m: re.Match[str], method=method, setter=setter) -> str:
        arg = m.group(1).strip()
        if arg in ("''", '""'):
            return f"{setter}({arg})"
        return f"((msg) => {{ {setter}(msg); if (msg) alert.{method}(msg) }})({arg})"

    text = re.sub(rf"{setter}\(([^)]*)\)", repl, text)

text = text.replace("          formError={formError}\n", "")
text = text.replace("          patientError={patientError}\n", "")
# Clean leftover blank statement lines from removed clear calls
text = re.sub(r"(?m)^[ \t]*\n(?=[ \t]*\n)", "", text)

home.write_text(text, encoding="utf-8")
print("patched", home)

modal = root / "apps/sched/src/components/events/EventEditorModal.tsx"
mtext = modal.read_text(encoding="utf-8")
if "useAlert" not in mtext:
    mtext = mtext.replace(
        "import { DURATIONS, KINDS, formatDuration, minutesSinceMidnight } from '../../lib/schedule-ui.ts'",
        "import { useAlert } from '../../../../../packages/ui-kit/src/components/alert-toast'\n"
        "import { DURATIONS, KINDS, formatDuration, minutesSinceMidnight } from '../../lib/schedule-ui.ts'",
    )
mtext = mtext.replace("  formError: string\n", "")
mtext = mtext.replace("  formError,\n", "")
mtext = mtext.replace(
    '          {formError && <p className="form-error" role="alert">{formError}</p>}\n',
    "",
)
# DST missing local time branch
old_dst = '''              return <p className="form-error" role="alert">That local time does not exist because clocks move forward. Choose another time.</p>'''
new_dst = '''              return <DstGapNotice />'''
if old_dst in mtext:
    mtext = mtext.replace(old_dst, new_dst)
    helper = '''
function DstGapNotice() {
  const alert = useAlert()
  useEffect(() => {
    alert.error('That local time does not exist because clocks move forward. Choose another time.')
  }, [alert])
  return null
}

'''
    if "function DstGapNotice" not in mtext:
        mtext = mtext.replace("function initials(name: string) {", helper + "function initials(name: string) {")
modal.write_text(mtext, encoding="utf-8")
print("patched", modal)

side = root / "apps/sched/src/components/layout/ScheduleSidebar.tsx"
stext = side.read_text(encoding="utf-8")
stext = stext.replace(
    '            {patientError && <span className="form-error" role="alert">{patientError}</span>}\n',
    "",
)
side.write_text(stext, encoding="utf-8")
print("patched", side)
print("done")
