package fr.officinadisegni.mijonote;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // Menu « Partager » d'Instagram, TikTok, Chrome… : le texte partagé devient mijonote://partage?texte=…,
    // que l'appli web lit comme un lien d'ouverture (native.js, « appUrlOpen » / « getLaunchUrl »).
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        convertirPartage(getIntent());
        registerPlugin(WidgetPlugin.class); // widget de l'écran d'accueil
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        convertirPartage(intent);
        super.onNewIntent(intent);
    }

    private static void convertirPartage(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        StringBuilder texte = new StringBuilder();
        CharSequence sujet = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT);
        CharSequence corps = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (corps != null) texte.append(corps);
        if (sujet != null && (corps == null || !corps.toString().contains(sujet))) texte.append("\n").append(sujet);
        String t = texte.toString().trim();
        if (t.isEmpty()) return;
        if (t.length() > 6000) t = t.substring(0, 6000);
        intent.setAction(Intent.ACTION_VIEW);
        intent.setData(new Uri.Builder().scheme("mijonote").authority("partage").appendQueryParameter("texte", t).build());
    }
}
