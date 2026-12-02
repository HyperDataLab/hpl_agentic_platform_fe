"use client";

import { type FormEvent, useId, useState } from "react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useCreateSourceAccount, useUpdateSourceAccount } from "@/hooks/use-source-settings";
import type { LiteratureSource, SourceAccount, SourceAccountInput } from "@/lib/api/services/fetch-source-settings";

import type { SourceInfo } from "./source-info";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What a row calls an account: its label, else its email, else its place in the list. */
export function accountName(account: Pick<SourceAccount, "label" | "email">, index: number) {
  return account.label.trim() || account.email.trim() || `Account ${index + 1}`;
}

function AccountForm({
  source,
  info,
  account,
  index,
  onDone,
}: {
  readonly source: LiteratureSource;
  readonly info: SourceInfo;
  readonly account?: SourceAccount;
  readonly index: number;
  readonly onDone: () => void;
}) {
  const id = useId();
  const [label, setLabel] = useState(account?.label ?? "");
  const [email, setEmail] = useState(account?.email ?? "");
  const [apiKey, setApiKey] = useState("");
  const create = useCreateSourceAccount(source.id);
  const update = useUpdateSourceAccount(source.id);
  const pending = create.isPending || update.isPending;
  const askEmail = info.fields.includes("email");
  const askKey = info.fields.includes("api_key");
  const keepsKey = Boolean(account?.has_key);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedEmail = email.trim();
    const trimmedKey = apiKey.trim();
    if (askEmail && trimmedEmail && !EMAIL.test(trimmedEmail)) {
      toast.error("Enter a valid email address.");
      return;
    }
    if (!account && !trimmedEmail && !trimmedKey) {
      toast.error(askKey ? "Enter an API key or an email." : "Enter an email.");
      return;
    }
    const input: SourceAccountInput = { label: label.trim() };
    if (askEmail) input.email = trimmedEmail;
    // On a change, an empty key field keeps the saved key: the key is left out of the body.
    if (askKey && trimmedKey) input.api_key = trimmedKey;
    const name = accountName({ label: input.label ?? "", email: trimmedEmail }, index);

    if (account) {
      update.mutate(
        { accountId: account.id, input },
        {
          onSuccess: () => {
            toast.success(`${info.name} account saved`, { description: name });
            onDone();
          },
        },
      );
      return;
    }
    create.mutate(
      { ...input, enabled: true },
      {
        onSuccess: () => {
          toast.success(`${info.name} account added`, { description: name });
          onDone();
        },
      },
    );
  };

  const removeKey = () => {
    if (!account) return;
    update.mutate(
      { accountId: account.id, input: { api_key: "" } },
      {
        onSuccess: () => {
          setApiKey("");
          toast.success(`${info.name} key removed`, { description: accountName(account, index) });
          onDone();
        },
      },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={`${id}-label`}>Label</FieldLabel>
          <Input
            id={`${id}-label`}
            autoComplete="off"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Lab account 1"
          />
          <FieldDescription>Optional. A name to tell the accounts apart.</FieldDescription>
        </Field>
        {askEmail && (
          <Field>
            <FieldLabel htmlFor={`${id}-email`}>{info.emailLabel}</FieldLabel>
            <Input
              id={`${id}-email`}
              type="email"
              inputMode="email"
              autoComplete="off"
              spellCheck={false}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@hyperdatalab.org"
            />
            {info.emailDescription && <FieldDescription>{info.emailDescription}</FieldDescription>}
          </Field>
        )}
        {askKey && (
          <Field>
            <FieldLabel htmlFor={`${id}-key`}>{info.keyLabel}</FieldLabel>
            <Input
              id={`${id}-key`}
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={keepsKey ? "Leave empty to keep the current key" : "Paste the key"}
            />
            <FieldDescription>
              {keepsKey ? `Saved key ${account?.key_hint}. ` : ""}
              {info.keyDescription}
            </FieldDescription>
          </Field>
        )}
      </FieldGroup>
      <DialogFooter className="sm:justify-between">
        {keepsKey && askKey ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={removeKey} disabled={pending}>
            Remove key
          </Button>
        ) : (
          <span className="max-sm:hidden" />
        )}
        <Button type="submit" disabled={pending}>
          {pending && <Spinner />}
          {account ? "Save" : "Add account"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Adds an account to a source, or changes one when `account` is given. */
export function AccountDialog({
  source,
  info,
  account,
  index,
  open,
  onOpenChange,
}: {
  readonly source: LiteratureSource;
  readonly info: SourceInfo;
  readonly account?: SourceAccount;
  /** The account's place in the list; a new account goes last. */
  readonly index: number;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{account ? `Edit ${info.name} account` : `Add a ${info.name} account`}</DialogTitle>
          <DialogDescription>{info.help}</DialogDescription>
        </DialogHeader>
        {/* The form mounts with the dialog, so it opens with the account's values each time. */}
        {open && (
          <AccountForm source={source} info={info} account={account} index={index} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
