#!/usr/bin/env bash
# Sourced by setup.sh. Defines is_valid_dns_hostname and normalizes nothing; callers lowercase first.
# Valid: 2+ labels, each 1-63 chars of a-z 0-9 '-', no leading/trailing '-', total <= 253,
# no trailing dot, and the last label is not all digits (rejects raw IPv4 addresses).
is_valid_dns_hostname() {
  local host="$1" label
  [ -n "$host" ] && [ "${#host}" -le 253 ] || return 1
  [[ "$host" == *.* ]] || return 1
  [[ "$host" =~ ^[a-z0-9.-]+$ ]] || return 1
  local IFS=.
  local -a labels
  read -r -a labels <<<"$host"
  [ "${#labels[@]}" -ge 2 ] || return 1
  # "a..b" and a trailing dot leave an empty label or a different label count than dots+1
  local dots="${host//[^.]/}"
  [ "${#labels[@]}" -eq $((${#dots} + 1)) ] || return 1
  for label in "${labels[@]}"; do
    [ -n "$label" ] && [ "${#label}" -le 63 ] || return 1
    [[ "$label" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$ ]] || return 1
  done
  [[ "${labels[-1]}" =~ ^[0-9]+$ ]] && return 1
  return 0
}
