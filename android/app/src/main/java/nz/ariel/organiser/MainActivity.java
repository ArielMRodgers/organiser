package nz.ariel.organiser;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.SystemBarStyle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import nz.ariel.organiser.share.SharePlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SharePlugin.class);
        super.onCreate(savedInstanceState);
        // The page draws a black strip behind the navigation buttons, so their icons must be light whatever the system theme.
        EdgeToEdge.enable(this, SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT));
    }
}
