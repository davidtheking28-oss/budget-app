export async function budgetOwnerId(db, clientUserId) {
  const { data, error } = await db.from('households').select('owner_id').eq('member_id', clientUserId).maybeSingle();
  return { id: data?.owner_id || clientUserId, error };
}
