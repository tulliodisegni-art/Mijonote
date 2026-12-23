package fr.officinadisegni.mijonote;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** Widget Mijonote (écran d'accueil Android) : l'idée du jour avec sa photo et les autres repas de la journée.
 *  Mêmes données que le widget iPhone, écrites par WidgetPlugin. Les jours suivants, si l'appli n'est pas rouverte,
 *  il pioche dans la réserve de recettes du carnet. */
public class WidgetAccueil extends AppWidgetProvider {

    static void majTous(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, WidgetAccueil.class));
        if (ids.length > 0) new WidgetAccueil().onUpdate(ctx, m, ids);
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
        List<JSONObject> plats = platsDuJour(ctx);
        for (int id : ids) m.updateAppWidget(id, vue(ctx, plats));
    }

    private static List<JSONObject> platsDuJour(Context ctx) {
        List<JSONObject> res = new ArrayList<>();
        try {
            File f = new File(WidgetPlugin.dossier(ctx), "donnees.json");
            if (!f.exists()) return res;
            JSONObject d = new JSONObject(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8));
            JSONArray menu = d.optJSONArray("menu"), reserve = d.optJSONArray("reserve");
            SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd", Locale.FRANCE);
            String jour = d.optString("jour", "");
            if (jour.equals(fmt.format(new Date())) && menu != null && menu.length() > 0) {
                for (int i = 0; i < menu.length(); i++) res.add(menu.getJSONObject(i));
                return res;
            }
            JSONArray tous = reserve != null && reserve.length() > 0 ? reserve : menu;
            if (tous == null || tous.length() == 0) return res;
            long decalage = 1;
            try {
                Date debut = fmt.parse(jour);
                if (debut != null) decalage = Math.max(1, Math.round((fmt.parse(fmt.format(new Date())).getTime() - debut.getTime()) / 86400000.0));
            } catch (Exception ignore) {}
            boolean soir = Calendar.getInstance().get(Calendar.HOUR_OF_DAY) >= 14;
            for (int i = 0; i < Math.min(3, tous.length()); i++) {
                JSONObject p = new JSONObject(tous.getJSONObject((int) ((decalage * 3 + i) % tous.length())).toString());
                p.put("etiquette", i == 0 ? (soir ? "Ce soir ?" : "Ce midi ?") : JSONObject.NULL);
                res.add(p);
            }
        } catch (Exception ignore) {}
        return res;
    }

    private static PendingIntent ouvrir(Context ctx, String id, int code) {
        Uri u = id == null || id.isEmpty() ? Uri.parse("mijonote://ouvrir")
                : new Uri.Builder().scheme("mijonote").authority("recette").appendQueryParameter("id", id).build();
        Intent i = new Intent(Intent.ACTION_VIEW, u, ctx, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static RemoteViews vue(Context ctx, List<JSONObject> plats) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_accueil);
        if (plats.isEmpty()) {
            v.setTextViewText(R.id.w_etiquette, "MIJONOTE");
            v.setTextViewText(R.id.w_titre, "Ouvre Mijonote pour voir l'idée du jour");
            v.setViewVisibility(R.id.w_sous, View.GONE);
            v.setViewVisibility(R.id.w_trait, View.GONE);
            v.setViewVisibility(R.id.w_autre1, View.GONE);
            v.setViewVisibility(R.id.w_autre2, View.GONE);
            v.setImageViewResource(R.id.w_photo, R.drawable.widget_sans_photo);
            v.setOnClickPendingIntent(R.id.w_racine, ouvrir(ctx, null, 0));
            return v;
        }
        JSONObject p = plats.get(0);
        v.setTextViewText(R.id.w_etiquette, "L'IDÉE DU JOUR");
        v.setTextViewText(R.id.w_titre, p.optString("titre"));
        String sous = p.optString("sous", "");
        v.setTextViewText(R.id.w_sous, sous);
        v.setViewVisibility(R.id.w_sous, sous.isEmpty() || "null".equals(sous) ? View.GONE : View.VISIBLE);
        Bitmap b = null;
        String photo = p.optString("photo", "");
        if (!photo.isEmpty() && !"null".equals(photo)) {
            File f = new File(WidgetPlugin.dossier(ctx), photo);
            if (f.exists()) b = BitmapFactory.decodeFile(f.getPath());
        }
        if (b != null) v.setImageViewBitmap(R.id.w_photo, b); else v.setImageViewResource(R.id.w_photo, R.drawable.widget_sans_photo);
        v.setOnClickPendingIntent(R.id.w_racine, ouvrir(ctx, p.optString("id"), 0));
        int[] lignes = {R.id.w_autre1, R.id.w_autre2};
        v.setViewVisibility(R.id.w_trait, plats.size() > 1 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < lignes.length; i++) {
            if (i + 1 < plats.size()) {
                JSONObject a = plats.get(i + 1);
                String et = a.isNull("etiquette") ? "Aussi" : a.optString("etiquette", "Aussi");
                v.setTextViewText(lignes[i], et + "  " + a.optString("titre"));
                v.setViewVisibility(lignes[i], View.VISIBLE);
                v.setOnClickPendingIntent(lignes[i], ouvrir(ctx, a.optString("id"), i + 1));
            } else v.setViewVisibility(lignes[i], View.GONE);
        }
        return v;
    }
}
