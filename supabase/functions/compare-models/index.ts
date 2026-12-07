// Fonction de test temporaire, désactivée le 7 déc. 2026 : elle a servi à comparer Claude
// et OpenAI sur les mêmes conversations (étape 5 du cahier des charges ; résultat dans
// DECISIONS.md). Elle ne fait plus rien, pour qu'aucune clé ne puisse être utilisée à
// travers elle.

Deno.serve(() =>
  new Response(JSON.stringify({ error: "gone" }), { status: 410, headers: { "Content-Type": "application/json" } })
);
