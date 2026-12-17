"use client";
/**
 * Rich-text editor for the RFQ email (specs/05-spec-selectVendorsForRfq.md section 5.2): a
 * contentEditable area with a small formatting toolbar. No dependency. The HTML it produces is
 * sanitised again on the server before it is sent to Opus.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, IconButton, Stack, Tooltip, Typography, useTheme } from "@mui/material";
import Icon from "./Icon";

const TOOLS = [
  { cmd: "bold", icon: "format_bold", label: "Bold" },
  { cmd: "italic", icon: "format_italic", label: "Italic" },
  { cmd: "underline", icon: "format_underlined", label: "Underline" },
  { cmd: "insertUnorderedList", icon: "format_list_bulleted", label: "Bulleted list" },
  { cmd: "insertOrderedList", icon: "format_list_numbered", label: "Numbered list" },
] as const;

export default function EmailDraftEditor({
  id, label, initialHtml, resetLabel, onChange, onEditedChange, disabled,
}: {
  id: string;
  label: string;
  /** The draft to start from, and to go back to on reset */
  initialHtml: string;
  resetLabel: string;
  onChange: (html: string) => void;
  onEditedChange?: (edited: boolean) => void;
  disabled?: boolean;
}) {
  const t = useTheme().palette.m3;
  const ref = useRef<HTMLDivElement>(null);
  /** The browser's serialisation of initialHtml, to tell whether the text was edited */
  const baseline = useRef("");
  const [edited, setEdited] = useState(false);
  const [focused, setFocused] = useState(false);
  // Same object between renders: React compares dangerouslySetInnerHTML by identity and would otherwise
  // rewrite the editor (and lose the user's edits) on every re-render.
  const serverHtml = useMemo(() => ({ __html: initialHtml }), [initialHtml]);

  const load = () => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = initialHtml;
    baseline.current = el.innerHTML;
    setEdited(false);
    onEditedChange?.(false);
    onChange(el.innerHTML);
  };
  // Uncontrolled: the DOM holds the text; React only loads it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [initialHtml]);

  const changed = () => {
    const el = ref.current;
    if (!el) return;
    const html = el.innerHTML;
    const e = html !== baseline.current;
    if (e !== edited) { setEdited(e); onEditedChange?.(e); }
    onChange(html);
  };

  const run = (cmd: string) => {
    ref.current?.focus();
    document.execCommand(cmd, false);
    changed();
  };

  return (
    <Box>
      <Typography id={`${id}-label`} variant="body2" sx={{ fontWeight: 500, mb: 0.75 }}>{label}</Typography>
      <Box
        sx={{
          border: 1, borderRadius: 1, overflow: "hidden",
          borderColor: focused ? t.primary : t.outline,
          boxShadow: focused ? `inset 0 0 0 1px ${t.primary}` : "none",
          opacity: disabled ? 0.6 : 1,
        }}
      >
        <Stack direction="row" alignItems="center" gap={0.25} role="toolbar" aria-label="Formatting" aria-controls={id}
          sx={{ px: 0.5, py: 0.25, borderBottom: 1, borderColor: t.outlineVariant, bgcolor: t.surfaceContainer }}>
          {TOOLS.map((b) => (
            <Tooltip key={b.cmd} title={b.label}>
              <span>
                <IconButton size="small" aria-label={b.label} disabled={disabled}
                  // Keep the selection in the editor when the button is pressed.
                  onMouseDown={(e) => e.preventDefault()} onClick={() => run(b.cmd)}>
                  <Icon name={b.icon} size={20} />
                </IconButton>
              </span>
            </Tooltip>
          ))}
          <Box sx={{ flex: 1 }} />
          {edited && (
            <Button size="small" onClick={load} disabled={disabled} startIcon={<Icon name="restart_alt" size={18} />}>{resetLabel}</Button>
          )}
        </Stack>
        <Box
          ref={ref}
          id={id}
          role="textbox"
          aria-multiline="true"
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-help`}
          contentEditable={!disabled}
          suppressContentEditableWarning
          // Rendered on the server too, so the draft shows before hydration. React only rewrites it if
          // initialHtml changes; edits live in the DOM.
          dangerouslySetInnerHTML={serverHtml}
          onInput={changed}
          onFocus={() => { setFocused(true); document.execCommand("defaultParagraphSeparator", false, "p"); }}
          onBlur={() => setFocused(false)}
          onPaste={(e) => {
            // Paste as plain text: formatting from other apps is not kept.
            e.preventDefault();
            document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
            changed();
          }}
          onDrop={(e) => e.preventDefault()}
          sx={{
            minHeight: 280, maxHeight: 520, overflowY: "auto", px: 2, py: 1.5, outline: "none",
            typography: "body2", bgcolor: "background.paper", color: t.onSurface,
            "& p": { my: 1 }, "& p:first-of-type": { mt: 0 }, "& ul, & ol": { my: 1, pl: 3 },
          }}
        />
      </Box>
    </Box>
  );
}
