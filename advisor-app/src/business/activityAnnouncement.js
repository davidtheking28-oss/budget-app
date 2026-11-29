export function activityAnnouncements(documents, tasks, names) {
  const who = id => names.get(id) || 'לקוח';
  const uploads = new Map();
  for (const doc of documents) uploads.set(doc.client_id, (uploads.get(doc.client_id) || 0) + 1);
  return [
    ...[...uploads].map(([client, count]) => ({ title: 'מסמכים חדשים מלקוח', body: `${who(client)} העלה ${count === 1 ? 'מסמך' : count + ' מסמכים'}` })),
    ...tasks.map(task => ({ title: 'משימה הושלמה', body: `${who(task.client_id)} סימן כהושלמה: ${task.title}` }))
  ];
}
