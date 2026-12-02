"use client";

import { useState } from "react";

import { ExternalLink, KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useDeleteSourceAccount, useUpdateSourceAccount } from "@/hooks/use-source-settings";
import type { LiteratureSource, SourceAccount } from "@/lib/api/services/fetch-source-settings";

import { timeAgo } from "../../../projects/[projectId]/_components/dataset-format";
import { AccountDialog, accountName } from "./account-dialog";
import { type SourceInfo, sourceInfo } from "./source-info";

function AccountRow({
  source,
  info,
  account,
  index,
}: {
  readonly source: LiteratureSource;
  readonly info: SourceInfo;
  readonly account: SourceAccount;
  readonly index: number;
}) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const update = useUpdateSourceAccount(source.id);
  const remove = useDeleteSourceAccount(source.id);
  const name = accountName(account, index);
  const askKey = info.fields.includes("api_key");

  const toggle = (enabled: boolean) =>
    update.mutate(
      { accountId: account.id, input: { enabled } },
      {
        onSuccess: () =>
          toast.success(enabled ? `${info.name} account turned on` : `${info.name} account turned off`, {
            description: name,
          }),
      },
    );

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <span className="w-5 shrink-0 text-muted-foreground text-sm tabular-nums" aria-hidden="true">
        {index + 1}.
      </span>
      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="truncate font-medium text-sm">{name}</span>
          {!account.enabled && (
            <Badge variant="outline" className="border-transparent bg-muted text-muted-foreground">
              Off
            </Badge>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground text-xs">
          {account.email && account.email !== name && <span className="truncate">{account.email}</span>}
          {askKey && (
            <span className="inline-flex items-center gap-1 font-mono">
              <KeyRound className="size-3" aria-hidden="true" />
              {account.has_key ? account.key_hint || "Key saved" : "No key"}
            </span>
          )}
          {account.updated_at && (
            <span>
              Updated {timeAgo(account.updated_at)}
              {account.updated_by ? ` by ${account.updated_by}` : ""}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-1">
        <Switch
          checked={account.enabled}
          onCheckedChange={toggle}
          disabled={update.isPending}
          aria-label={`Use ${name}`}
          className="mr-2"
        />
        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${name}`} onClick={() => setEditing(true)}>
          <Pencil />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete ${name}`}
          className="hover:text-destructive"
          onClick={() => setDeleting(true)}
          disabled={remove.isPending}
        >
          <Trash2 />
        </Button>
      </div>
      <AccountDialog
        source={source}
        info={info}
        account={account}
        index={index}
        open={editing}
        onOpenChange={setEditing}
      />
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this {info.name} account?</AlertDialogTitle>
            <AlertDialogDescription>
              Runs stop using {name}, and its saved key is deleted. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                remove.mutate(account.id, {
                  onSuccess: () => toast.success(`${info.name} account deleted`, { description: name }),
                })
              }
            >
              Delete account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

/** One literature source: where its key comes from, and the accounts runs use, in the order they try them. */
export function SourceCard({ source }: { readonly source: LiteratureSource }) {
  const [adding, setAdding] = useState(false);
  const info = sourceInfo(source);
  const needsNothing = info.fields.length === 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{info.name}</CardTitle>
        {info.summary && <CardDescription>{info.summary}</CardDescription>}
        {!needsNothing && (
          <CardAction>
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              <Plus data-icon="inline-start" />
              Add account
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {needsNothing ? (
          <p className="text-muted-foreground text-sm">No API key needed.</p>
        ) : (
          <>
            <div className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <p className="text-muted-foreground text-sm">{info.help}</p>
              {info.keyUrl && (
                <Button asChild size="sm" variant="outline" className="shrink-0 self-start sm:self-center">
                  <a href={info.keyUrl} target="_blank" rel="noopener noreferrer">
                    {info.linkLabel}
                    <ExternalLink data-icon="inline-end" aria-hidden="true" />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </Button>
              )}
            </div>
            {source.accounts.length ? (
              <ol className="divide-y">
                {source.accounts.map((account, index) => (
                  <AccountRow key={account.id} source={source} info={info} account={account} index={index} />
                ))}
              </ol>
            ) : (
              <p className="text-muted-foreground text-sm">
                No accounts yet. Runs search {info.name} without a key, under its shared limits.
              </p>
            )}
          </>
        )}
      </CardContent>
      {!needsNothing && (
        <AccountDialog
          source={source}
          info={info}
          index={source.accounts.length}
          open={adding}
          onOpenChange={setAdding}
        />
      )}
    </Card>
  );
}
