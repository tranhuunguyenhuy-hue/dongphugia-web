// Design Lab header "context" entries -> real facet filters (T01 install_form, T02 seat_kind).
export const CONTEXT_ROUTES: Record<string, [string, string, string[]]> = {
  'T01/one_piece': ['T01', 'install_form', ['mot_khoi']], 'T01/two_piece': ['T01', 'install_form', ['hai_khoi']],
  'T01/wall_hung': ['T01', 'install_form', ['treo_tuong']], 'T01/integrated': ['T01', 'install_form', ['thong_minh']],
  'T02/standard': ['T02', 'seat_kind', ['dong_em', 'dong_thuong']], 'T02/mechanical': ['T02', 'seat_kind', ['rua_co']],
  'T02/electronic': ['T02', 'seat_kind', ['dien_tu']],
}
