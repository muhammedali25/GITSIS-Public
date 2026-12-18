-- Project deletion removes the receipt through its scenario or analysis, and
-- its publication through a separate cascade. Check their FK after both paths
-- finish so a restored database can execute them in either trigger order.
ALTER TABLE "WhatIfConversion"
  ALTER CONSTRAINT "WhatIfConversion_projectId_publicationId_fkey" DEFERRABLE INITIALLY DEFERRED;
