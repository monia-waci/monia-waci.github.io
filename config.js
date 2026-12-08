/* MONIA - réglages de l'envoi automatique vers le Google Drive du responsable.
   url_envoi : adresse de la « web app » Google (finit par /exec). Laissée vide = pas d'envoi,
   l'application fonctionne alors exactement comme avant (export ZIP à la main).
   cle_projet : doit être IDENTIQUE à CLE_PROJET dans google_drive/Code.gs (simple filtre anti-spam,
   ce n'est pas un vrai mot de passe). */
window.MONIA_CONFIG = {
  url_envoi: 'https://script.google.com/macros/s/AKfycbyKDPHux7_4mi1_A3QCx69B41b-iJ_fWdpM-L26bVYpqCj6JrhDYj0athfo9tU7Lyat/exec',
  cle_projet: 'monia-waci-2026'
};
