package fr.officinadisegni.mijonote;

import android.content.Context;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONObject;

/** Widget de l'écran d'accueil : la page web prépare ce qu'il affiche (donnees.json + petites photos),
 *  on l'écrit dans le dossier privé de l'appli puis on redessine le widget (WidgetAccueil.java). */
@CapacitorPlugin(name = "Widget")
public class WidgetPlugin extends Plugin {
    static File dossier(Context ctx) { return new File(ctx.getFilesDir(), "widget"); }

    @PluginMethod
    public void maj(PluginCall call) {
        Context ctx = getContext();
        File d = dossier(ctx);
        try {
            if (!d.exists() && !d.mkdirs()) throw new Exception("dossier");
            Set<String> gardes = new HashSet<>();
            gardes.add("donnees.json");
            JSArray images = call.getArray("images", new JSArray());
            for (int i = 0; i < images.length(); i++) {
                JSONObject img = images.getJSONObject(i);
                String nom = img.optString("nom", "");
                if (!nom.matches("[A-Za-z0-9_-]{1,40}\\.jpg")) continue;
                byte[] data = Base64.decode(img.optString("b64", ""), Base64.DEFAULT);
                if (data.length == 0 || data.length > 600_000) continue;
                ecrire(new File(d, nom), data);
                gardes.add(nom);
            }
            File[] fichiers = d.listFiles();
            if (fichiers != null) for (File f : fichiers) if (!gardes.contains(f.getName())) f.delete();
            ecrire(new File(d, "donnees.json"), call.getString("donnees", "{}").getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            call.reject("Écriture impossible", "ECRITURE");
            return;
        }
        WidgetAccueil.majTous(ctx);
        call.resolve(new JSObject());
    }

    private static void ecrire(File f, byte[] data) throws Exception {
        File tmp = new File(f.getPath() + ".tmp");
        try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(data); }
        if (!tmp.renameTo(f)) throw new Exception("renommage");
    }
}
