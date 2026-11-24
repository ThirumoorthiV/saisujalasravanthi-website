// Admin-only: who can use the CMS.
import { useEffect, useState, type FormEvent } from "react";
import { Dropdown } from "@/components/ui/Dropdown";
import { useAccessRequests, useStaff } from "./AdminApp";
import { useConfirm } from "./confirm";
import {
  approveAccess,
  createStaffAccount,
  listAccessRequests,
  listStaff,
  rejectAccess,
  removeStaff,
  saveStaff,
  type AccessRequest,
  type StaffMember,
} from "./api";
import { Avatar, Button, Card, errorMessage, inputClass, Notice, PageTitle, Spinner, timeAgo } from "./ui";

const ROLE_OPTIONS = [
  { value: "editor", label: "Editor" },
  { value: "admin", label: "Admin" },
];

export function StaffPage() {
  const me = useStaff();
  const confirm = useConfirm();
  const [staff, setStaff] = useState<StaffMember[]>();
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [form, setForm] = useState<StaffMember>({ uid: "", name: "", email: "", role: "editor" });
  const [busy, setBusy] = useState(false);

  const load = () =>
    listStaff()
      .then((list) => setStaff(list.sort((a, b) => a.name.localeCompare(b.name))))
      .catch((err) => setMessage({ tone: "error", text: errorMessage(err) }));

  useEffect(() => {
    load();
  }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const member = await createStaffAccount({ name: form.name.trim(), email: form.email.trim(), role: form.role });
      setMessage({
        tone: "success",
        text: `Account created. ${member.name} will get an email from Firebase to set a password (ask them to check spam), then they can sign in here.`,
      });
      setForm({ uid: "", name: "", email: "", role: "editor" });
      load();
    } catch (err) {
      setMessage({ tone: "error", text: errorMessage(err) });
    }
    setBusy(false);
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const member = { uid: form.uid.trim(), name: form.name.trim(), email: form.email.trim(), role: form.role };
    if (!member.name || !member.email) return setMessage({ tone: "error", text: "Fill in the name and email above too." });
    if (!/^[A-Za-z0-9]{20,128}$/.test(member.uid)) {
      return setMessage({ tone: "error", text: "That doesn't look like a User ID. Copy it from the CMS sign-in page or Firebase → Authentication → Users." });
    }
    try {
      await saveStaff(member, staff?.find((s) => s.uid === member.uid));
      setMessage({ tone: "success", text: `${member.name} can now sign in to the CMS.` });
      setForm({ uid: "", name: "", email: "", role: "editor" });
      load();
    } catch (err) {
      setMessage({ tone: "error", text: errorMessage(err) });
    }
  };

  const update = async (member: StaffMember, role: StaffMember["role"] | null) => {
    if (
      role === null &&
      !(await confirm({
        title: "Remove CMS access?",
        message: (
          <>
            <strong className="mb-1 block text-ink-900">
              {member.name} ({member.email})
            </strong>
            They will no longer be able to sign in to the CMS. You can add them back later.
          </>
        ),
        confirmLabel: "Yes, remove",
      }))
    )
      return;
    try {
      if (role === null) await removeStaff(member);
      else await saveStaff({ ...member, role }, member);
      load();
    } catch (err) {
      setMessage({ tone: "error", text: errorMessage(err) });
    }
  };

  return (
    <>
      <PageTitle>Staff access</PageTitle>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <AccessRequests onChange={load} onMessage={setMessage} />
      {!staff ? (
        <Spinner />
      ) : (
        // A list rather than a table, so it fits phones: name and email, then role and Remove.
        <ul className="mb-8 divide-y divide-ink-200 rounded-lg border border-ink-200 bg-white">
          {staff.map((m) => (
            <li key={m.uid} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 md:flex-col md:items-stretch md:gap-3 lg:flex-row lg:items-center lg:gap-4">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={m.name} photo={m.photo} className="h-10 w-10 text-sm" />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-ink-900">{m.name}</p>
                  <p className="truncate text-sm text-ink-600" title={m.email}>
                    {m.email}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 pl-[52px] sm:pl-0 md:pl-[52px] lg:pl-0">
                {m.uid === me.uid ? (
                  <span className="rounded-full bg-maroon-50 px-3 py-1 text-sm font-semibold text-maroon-700">Admin (you)</span>
                ) : (
                  <>
                    <Dropdown
                      ariaLabel={`Role for ${m.name}`}
                      value={m.role}
                      onChange={(v) => update(m, v as StaffMember["role"])}
                      options={ROLE_OPTIONS}
                      className="w-36"
                    />
                    <Button variant="ghost" onClick={() => update(m, null)}>
                      Remove
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Card className="max-w-2xl">
        <h2 className="font-heading text-lg font-bold text-maroon-900">Add a staff member</h2>
        <p className="mt-1 text-[15px]">
          This creates their login and emails them a link to set their own password. Then they sign in at this CMS address
          (the website's <strong>Sign in</strong> link, or <strong>/login/</strong>).
        </p>
        <p className="mt-2 text-sm text-ink-600">
          <strong>Editors</strong> manage the website content. <strong>Admins</strong> can also see form submissions and manage staff.
        </p>
        <form onSubmit={create} className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-semibold">
            Name
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`${inputClass} mt-1`} />
          </label>
          <label className="block text-sm font-semibold">
            Email
            <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={`${inputClass} mt-1`} />
          </label>
          <div className="text-sm font-semibold">
            <span id="new-role-label">Role</span>
            <Dropdown
              labelId="new-role-label"
              value={form.role}
              onChange={(v) => setForm({ ...form, role: v as StaffMember["role"] })}
              options={ROLE_OPTIONS}
            />
          </div>
          <div className="flex items-end">
            <Button type="submit" disabled={busy} className="w-full sm:w-auto">
              {busy ? "Creating…" : "Create account & send invite"}
            </Button>
          </div>
        </form>

        <details className="mt-6 border-t border-ink-200 pt-4">
          <summary className="cursor-pointer text-sm font-semibold text-maroon-700">Already has a login? Add by User ID</summary>
          <p className="mt-2 text-sm text-ink-600">
            When someone with a login but no access signs in, the CMS shows their User ID. Paste it here with the name and email above.
          </p>
          <form onSubmit={add} className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              required
              aria-label="User ID"
              placeholder="User ID"
              value={form.uid}
              onChange={(e) => setForm({ ...form, uid: e.target.value })}
              className={`${inputClass} font-mono sm:max-w-sm`}
            />
            <Button type="submit" variant="secondary" disabled={busy} className="w-full shrink-0 sm:w-auto">
              Give access
            </Button>
          </form>
        </details>
      </Card>
    </>
  );
}

/**
 * People who signed in (e.g. with Google) but aren't staff yet: the admin picks a role and
 * approves, or rejects. Shown only while there are requests waiting.
 */
function AccessRequests({
  onChange,
  onMessage,
}: {
  onChange: () => void;
  onMessage: (m: { tone: "error" | "success"; text: string }) => void;
}) {
  const confirm = useConfirm();
  const { refresh } = useAccessRequests();
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [roles, setRoles] = useState<Record<string, StaffMember["role"]>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = () =>
    listAccessRequests()
      .then(setRequests)
      .catch((err) => onMessage({ tone: "error", text: errorMessage(err) }));

  useEffect(() => {
    load();
  }, []);

  const decide = async (request: AccessRequest, approve: boolean) => {
    const role = roles[request.uid] ?? "editor";
    if (
      !approve &&
      !(await confirm({
        title: "Reject this request?",
        message: (
          <>
            <strong className="mb-1 block text-ink-900">
              {request.name} ({request.email})
            </strong>
            They won't get access to the CMS. If you change your mind later, add them under “Already has a login?” below.
          </>
        ),
        confirmLabel: "Yes, reject",
      }))
    )
      return;
    setBusy(request.uid);
    try {
      if (approve) {
        await approveAccess(request, role);
        onMessage({ tone: "success", text: `${request.name} can now use the CMS as ${role === "admin" ? "an Admin" : "an Editor"}. They just need to refresh the page or sign in again.` });
      } else {
        await rejectAccess(request);
        onMessage({ tone: "success", text: `Request from ${request.name} rejected.` });
      }
      await load();
      refresh();
      onChange();
    } catch (err) {
      onMessage({ tone: "error", text: errorMessage(err) });
    }
    setBusy(null);
  };

  if (requests.length === 0) return null;

  return (
    <section aria-labelledby="requests-title" className="mb-8 overflow-hidden rounded-lg border-2 border-gold-500 bg-white">
      <div className="border-b border-gold-500/40 bg-gold-100 px-4 py-3">
        <h2 id="requests-title" className="flex items-center gap-2 font-heading text-lg font-bold text-maroon-900">
          Access requests
          <span className="rounded-full bg-error px-2 py-0.5 font-body text-xs font-bold text-white">{requests.length}</span>
        </h2>
        <p className="text-sm text-ink-600">These people signed in and are asking to use the CMS. Choose a role and approve, or reject.</p>
      </div>
      <ul className="divide-y divide-ink-200">
        {requests.map((r) => (
          <li key={r.uid} className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:gap-4">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Avatar name={r.name} photo={r.photo} className="h-10 w-10 text-sm" />
              <div className="min-w-0">
                <p className="truncate font-semibold text-ink-900">{r.name}</p>
                <p className="truncate text-sm text-ink-600" title={r.email}>
                  {r.email}
                </p>
                {r.requestedAt && <p className="text-[13px] text-ink-600">Requested {timeAgo(r.requestedAt.toDate())}</p>}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <Dropdown
                ariaLabel={`Role for ${r.name}`}
                value={roles[r.uid] ?? "editor"}
                onChange={(v) => setRoles({ ...roles, [r.uid]: v as StaffMember["role"] })}
                options={ROLE_OPTIONS}
                className="col-span-2 sm:w-36"
              />
              <Button onClick={() => decide(r, true)} disabled={busy !== null}>
                {busy === r.uid ? "Saving…" : "Approve"}
              </Button>
              <Button variant="danger" onClick={() => decide(r, false)} disabled={busy !== null}>
                Reject
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
