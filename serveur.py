"""Petit serveur local pour MONIA (Python, sans rien installer de plus).
Il sert le dossier app_collecte sur http://localhost:8000 (le micro y est autorisé)."""
import http.server, mimetypes, os, sys

# Sous Windows, le type des fichiers .js est parfois mal reconnu : on le force.
mimetypes.add_type('text/javascript', '.js')
mimetypes.add_type('text/csv', '.csv')

os.chdir(os.path.dirname(os.path.abspath(__file__)))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000

class Gestionnaire(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

print('MONIA : ouvrez http://localhost:%d  (Ctrl+C pour arrêter)' % PORT)
http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Gestionnaire).serve_forever()
