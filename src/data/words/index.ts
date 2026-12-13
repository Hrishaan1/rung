/**
 * The dictionary, split into shards by letter range so that no single file
 * is large. Each shard is a plain string, one word per line; they are joined
 * here into one list. Everything is in the bundle — no network calls.
 */
import a from './a';
import b from './b';
import c from './c';
import d_e from './d-e';
import f_g from './f-g';
import h_k from './h-k';
import l_m from './l-m';
import n_p from './n-p';
import q_r from './q-r';
import s_a_m from './s-a-m';
import s_n_z from './s-n-z';
import t from './t';
import u_v from './u-v';
import w_z from './w-z';

export const WORDS =
  a +
  b +
  c +
  d_e +
  f_g +
  h_k +
  l_m +
  n_p +
  q_r +
  s_a_m +
  s_n_z +
  t +
  u_v +
  w_z;
