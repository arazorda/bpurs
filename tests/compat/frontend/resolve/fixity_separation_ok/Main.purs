module Main where

import Ops (type (<+>), (<+>))

-- Type `<+>` is infixr 4: Int <+> (String <+> Boolean)
-- Value `<+>` is infixl 6: (1 <+> "a") <+> true
-- To match the right-nested type, parenthesize value, or use left-nested type:
valLeft :: (Int <+> String) <+> Boolean
valLeft = 1 <+> "a" <+> true

valRight :: Int <+> String <+> Boolean
valRight = 1 <+> ("a" <+> true)
